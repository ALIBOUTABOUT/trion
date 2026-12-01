-- ==============================================================================
-- TRION.WEAR.OFF — Product Color Images & Custom Gallery Ordering Migration
-- Target: PostgreSQL 15+ / Supabase (SQL Editor)
-- Properties: 100% IDEMPOTENT (Safe to re-run), Non-destructive (Preserves data)
-- ==============================================================================

-- 1. Create product_images table
CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  storage_path TEXT,
  color TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast ordered lookup by product and color
CREATE INDEX IF NOT EXISTS idx_product_images_product_sort
  ON public.product_images(product_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_product_images_product_color
  ON public.product_images(product_id, color, sort_order ASC);

-- Ensure at most ONE main image per product at the database level
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_images_one_main
  ON public.product_images(product_id)
  WHERE is_main = TRUE;

-- 2. Enable Row Level Security (RLS) on product_images
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;

-- Ensure public.is_admin() exists safely
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp;

-- Public can view images for available products (admins can view all)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_images'
      AND policyname = 'Public can view images of available products'
  ) THEN
    CREATE POLICY "Public can view images of available products"
      ON public.product_images FOR SELECT
      USING (
        EXISTS (
          SELECT 1 FROM public.products p
          WHERE p.id = product_images.product_id
            AND (p.is_available = TRUE OR public.is_admin())
        )
      );
  END IF;
END $$;

-- Only verified admins can insert, update, delete product images
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_images'
      AND policyname = 'Admins can manage product images'
  ) THEN
    CREATE POLICY "Admins can manage product images"
      ON public.product_images FOR ALL
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;
END $$;

-- 3. Ensure Supabase Storage bucket & policies exist safely (Idempotent)
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', TRUE)
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Public can read product images'
  ) THEN
    CREATE POLICY "Public can read product images"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'product-images');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Admins can upload product images'
  ) THEN
    CREATE POLICY "Admins can upload product images"
      ON storage.objects FOR INSERT
      WITH CHECK (bucket_id = 'product-images' AND public.is_admin());
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Admins can delete product images'
  ) THEN
    CREATE POLICY "Admins can delete product images"
      ON storage.objects FOR DELETE
      USING (bucket_id = 'product-images' AND public.is_admin());
  END IF;
END $$;

-- 4. Safe non-destructive backfill from existing products.images[]
-- Preserves existing product records, image URLs, and their current display order.
-- Only runs for products that do not yet have rows in product_images.
INSERT INTO public.product_images (
  product_id,
  image_url,
  storage_path,
  color,
  sort_order,
  is_main
)
SELECT
  p.id AS product_id,
  trim(img.url) AS image_url,
  CASE
    WHEN img.url LIKE '%/storage/v1/object/public/product-images/%'
    THEN split_part(split_part(img.url, '/storage/v1/object/public/product-images/', 2), '?', 1)
    ELSE NULL
  END AS storage_path,
  NULL AS color,
  (img.ord - 1)::INTEGER AS sort_order,
  (img.ord = 1) AS is_main
FROM public.products p
CROSS JOIN LATERAL unnest(p.images) WITH ORDINALITY AS img(url, ord)
WHERE COALESCE(trim(img.url), '') <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.product_images pi
    WHERE pi.product_id = p.id
  );

-- 5. Atomic RPC to save a product's complete ordered gallery & color assignments
-- Runs inside a single transaction, enforces admin privilege, avoids unique
-- index conflicts when changing is_main, and keeps products.images synced.
CREATE OR REPLACE FUNCTION public.save_product_images(
  p_product_id UUID,
  p_images     JSONB
)
RETURNS SETOF public.product_images AS $$
DECLARE
  v_elem         JSONB;
  v_idx          INTEGER := 0;
  v_main_idx     INTEGER := -1;
  v_total_count  INTEGER := 0;
  v_kept_ids     UUID[] := '{}';
  v_img_id       UUID;
  v_image_url    TEXT;
  v_storage_path TEXT;
  v_color        TEXT;
  v_is_main      BOOLEAN;
  v_synced_urls  TEXT[] := '{}';
BEGIN
  -- Security check: admin only
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بتعديل صور المنتجات';
  END IF;

  -- Verify product exists
  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id) THEN
    RAISE EXCEPTION 'المنتج غير موجود';
  END IF;

  IF p_images IS NULL OR jsonb_typeof(p_images) <> 'array' THEN
    RAISE EXCEPTION 'قائمة الصور غير صالحة';
  END IF;

  v_total_count := jsonb_array_length(p_images);

  -- Clear all images if empty array
  IF v_total_count = 0 THEN
    DELETE FROM public.product_images WHERE product_id = p_product_id;
    UPDATE public.products
    SET images = '{}', updated_at = NOW()
    WHERE id = p_product_id;
    RETURN;
  END IF;

  -- Determine the single main image index (first explicit is_main=true, or default index 0)
  FOR v_idx IN 0 .. (v_total_count - 1) LOOP
    v_elem := p_images->v_idx;
    IF COALESCE((v_elem->>'is_main')::BOOLEAN, FALSE) = TRUE THEN
      v_main_idx := v_idx;
      EXIT;
    END IF;
  END LOOP;

  IF v_main_idx < 0 THEN
    v_main_idx := 0;
  END IF;

  -- Clear current is_main flags first so partial unique index cannot conflict
  UPDATE public.product_images
  SET is_main = FALSE
  WHERE product_id = p_product_id;

  -- Collect IDs of existing images that are being kept
  FOR v_idx IN 0 .. (v_total_count - 1) LOOP
    v_elem := p_images->v_idx;
    BEGIN
      v_img_id := NULLIF(trim(COALESCE(v_elem->>'id', '')), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
      v_img_id := NULL;
    END;

    IF v_img_id IS NOT NULL THEN
      v_kept_ids := array_append(v_kept_ids, v_img_id);
    END IF;
  END LOOP;

  -- Delete removed images
  IF array_length(v_kept_ids, 1) IS NULL THEN
    DELETE FROM public.product_images WHERE product_id = p_product_id;
  ELSE
    DELETE FROM public.product_images
    WHERE product_id = p_product_id
      AND NOT (id = ANY(v_kept_ids));
  END IF;

  -- Upsert/insert images in exact display order
  FOR v_idx IN 0 .. (v_total_count - 1) LOOP
    v_elem := p_images->v_idx;
    v_image_url := trim(COALESCE(v_elem->>'image_url', ''));

    IF v_image_url = '' THEN
      RAISE EXCEPTION 'رابط الصورة رقم % فارغ', (v_idx + 1);
    END IF;

    v_storage_path := NULLIF(trim(COALESCE(v_elem->>'storage_path', '')), '');
    IF v_storage_path IS NULL AND v_image_url LIKE '%/storage/v1/object/public/product-images/%' THEN
      v_storage_path := split_part(split_part(v_image_url, '/storage/v1/object/public/product-images/', 2), '?', 1);
    END IF;

    v_color := NULLIF(trim(COALESCE(v_elem->>'color', '')), '');
    v_is_main := (v_idx = v_main_idx);

    BEGIN
      v_img_id := NULLIF(trim(COALESCE(v_elem->>'id', '')), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
      v_img_id := NULL;
    END;

    IF v_img_id IS NOT NULL THEN
      UPDATE public.product_images
      SET
        image_url = v_image_url,
        storage_path = v_storage_path,
        color = v_color,
        sort_order = v_idx,
        is_main = v_is_main,
        updated_at = NOW()
      WHERE id = v_img_id
        AND product_id = p_product_id;

      IF NOT FOUND THEN
        INSERT INTO public.product_images (
          product_id, image_url, storage_path, color, sort_order, is_main
        ) VALUES (
          p_product_id, v_image_url, v_storage_path, v_color, v_idx, v_is_main
        );
      END IF;
    ELSE
      INSERT INTO public.product_images (
        product_id, image_url, storage_path, color, sort_order, is_main
      ) VALUES (
        p_product_id, v_image_url, v_storage_path, v_color, v_idx, v_is_main
      );
    END IF;

    v_synced_urls := array_append(v_synced_urls, v_image_url);
  END LOOP;

  -- Keep legacy products.images[] synchronized in exact display order
  UPDATE public.products
  SET
    images = v_synced_urls,
    updated_at = NOW()
  WHERE id = p_product_id;

  RETURN QUERY
  SELECT * FROM public.product_images
  WHERE product_id = p_product_id
  ORDER BY sort_order ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp;

REVOKE ALL ON FUNCTION public.save_product_images(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_product_images(UUID, JSONB) TO authenticated;

-- 6. Reload PostgREST schema cache so API sees product_images and RPC immediately
NOTIFY pgrst, 'reload schema';
