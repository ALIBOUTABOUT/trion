-- ==============================================================================
-- TRION.WEAR.OFF — Quick Fix: submit_order_atomic (Fix order number generator)
-- Target: Supabase Dashboard → SQL Editor
-- Fix: Replace gen_random_bytes with native gen_random_uuid() in standard catalog
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.submit_order_atomic(
  p_customer JSONB,
  p_items    JSONB
)
RETURNS JSONB AS $$
DECLARE
  v_full_name     TEXT;
  v_phone         TEXT;
  v_wilaya        TEXT;
  v_commune       TEXT;
  v_address       TEXT;
  v_notes         TEXT;
  
  v_customer_id   UUID;
  v_order_id      UUID;
  v_order_number  TEXT;
  
  v_delivery_fee  NUMERIC(10, 2) := 0.00;
  v_subtotal      NUMERIC(10, 2) := 0.00;
  v_total         NUMERIC(10, 2) := 0.00;
  
  v_item_elem     JSONB;
  v_variant_id    UUID;
  v_requested_qty INTEGER;
  
  v_variant_row   RECORD;
  v_unit_price    NUMERIC(10, 2);
  v_item_total    NUMERIC(10, 2);
BEGIN
  -- A. Validate Customer Parameters
  IF p_customer IS NULL THEN
    RAISE EXCEPTION 'بيانات العميل مطلوبة لإتمام الطلب';
  END IF;

  v_full_name := trim(COALESCE(p_customer->>'full_name', ''));
  v_phone     := trim(COALESCE(p_customer->>'phone', ''));
  v_wilaya    := trim(COALESCE(p_customer->>'wilaya', ''));
  v_commune   := trim(COALESCE(p_customer->>'commune', ''));
  v_address   := trim(COALESCE(p_customer->>'address', ''));
  v_notes     := NULLIF(trim(COALESCE(p_customer->>'notes', '')), '');

  IF length(v_full_name) < 2 THEN
    RAISE EXCEPTION 'يرجى إدخال الاسم واللقب بشكل صحيح';
  END IF;

  IF length(v_phone) < 9 THEN
    RAISE EXCEPTION 'يرجى إدخال رقم هاتف جزائري صالح للتواصل';
  END IF;

  IF length(v_wilaya) < 2 THEN
    RAISE EXCEPTION 'يرجى اختيار الولاية';
  END IF;

  IF length(v_commune) < 2 THEN
    RAISE EXCEPTION 'يرجى إدخال اسم البلدية';
  END IF;

  IF length(v_address) < 4 THEN
    RAISE EXCEPTION 'يرجى كتابة عنوان التوصيل بالتفصيل';
  END IF;

  -- B. Validate Cart Items
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'سلة التسوق فارغة، يرجى إضافة منتجات قبل الطلب';
  END IF;

  -- C. Fetch Trusted Delivery Fee from Store Settings (defaults to 0 / product price only)
  BEGIN
    SELECT COALESCE(NULLIF(value, '')::NUMERIC, 0.00)
    INTO v_delivery_fee
    FROM public.store_settings
    WHERE key = 'delivery_fee';
  EXCEPTION WHEN OTHERS THEN
    v_delivery_fee := 0.00;
  END;

  IF v_delivery_fee IS NULL OR v_delivery_fee < 0 THEN
    v_delivery_fee := 0.00;
  END IF;

  -- D. Loop 1: Concurrency Lock, Availability & Stock Check, Price Calculation & Deduction
  FOR v_item_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    BEGIN
      v_variant_id := (v_item_elem->>'variant_id')::UUID;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'معرف المنتج المطلوب غير صالح';
    END;

    v_requested_qty := (v_item_elem->>'quantity')::INTEGER;

    IF v_requested_qty IS NULL OR v_requested_qty <= 0 THEN
      RAISE EXCEPTION 'الكمية المطلوبة يجب أن تكون أكبر من الصفر';
    END IF;

    -- Pessimistic Lock (FOR UPDATE) guarantees no race condition / double-spending
    SELECT 
      pv.id,
      pv.stock,
      pv.color,
      pv.size,
      pv.price_adjustment,
      p.id AS product_id,
      p.name AS product_name,
      p.base_price,
      p.is_available
    INTO v_variant_row
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = v_variant_id
    FOR UPDATE OF pv;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'أحد المنتجات المحددة لم يعد متوفراً في المتجر';
    END IF;

    IF NOT v_variant_row.is_available THEN
      RAISE EXCEPTION 'المنتج "%" غير متاح للشراء في الوقت الحالي', v_variant_row.product_name;
    END IF;

    IF v_variant_row.stock < v_requested_qty THEN
      RAISE EXCEPTION 'الكمية المطلوبة من "%" غير متوفرة (الكمية المتبقية: %)', 
        v_variant_row.product_name, v_variant_row.stock;
    END IF;

    -- Trusted price calculation
    v_unit_price := GREATEST(0, v_variant_row.base_price + v_variant_row.price_adjustment);
    v_item_total := v_unit_price * v_requested_qty;
    v_subtotal := v_subtotal + v_item_total;

    -- Safely deduct inventory row
    UPDATE public.product_variants
    SET stock = stock - v_requested_qty
    WHERE id = v_variant_id;
  END LOOP;

  -- E. Grand Total
  v_total := v_subtotal + v_delivery_fee;

  -- F. Generate Unique Identifiers (Native PostgreSQL functions)
  v_customer_id  := gen_random_uuid();
  v_order_id     := gen_random_uuid();
  -- Format: TWO-YYMMDD-HEX (e.g. TWO-261123-A4F1B9)
  v_order_number := 'TWO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  -- G. Insert Customer Record
  INSERT INTO public.customers (
    id, full_name, phone, wilaya, commune, address
  ) VALUES (
    v_customer_id, v_full_name, v_phone, v_wilaya, v_commune, v_address
  );

  -- H. Insert Order Record
  INSERT INTO public.orders (
    id,
    order_number,
    customer_id,
    status,
    subtotal,
    delivery_fee,
    total,
    payment_method,
    notes
  ) VALUES (
    v_order_id,
    v_order_number,
    v_customer_id,
    'pending',
    v_subtotal,
    v_delivery_fee,
    v_total,
    'cod',
    v_notes
  );

  -- I. Insert Order Items Records
  FOR v_item_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_variant_id    := (v_item_elem->>'variant_id')::UUID;
    v_requested_qty := (v_item_elem->>'quantity')::INTEGER;

    SELECT 
      pv.color,
      pv.size,
      pv.price_adjustment,
      p.name AS product_name,
      p.base_price
    INTO v_variant_row
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = v_variant_id;

    v_unit_price := GREATEST(0, v_variant_row.base_price + v_variant_row.price_adjustment);
    v_item_total := v_unit_price * v_requested_qty;

    INSERT INTO public.order_items (
      order_id,
      variant_id,
      product_name,
      color,
      size,
      quantity,
      unit_price,
      total_price
    ) VALUES (
      v_order_id,
      v_variant_id,
      v_variant_row.product_name,
      v_variant_row.color,
      v_variant_row.size,
      v_requested_qty,
      v_unit_price,
      v_item_total
    );
  END LOOP;

  -- J. Return Success Payload to Frontend
  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'total', v_total
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp;

-- Grant execution permission to anonymous and authenticated users
GRANT EXECUTE ON FUNCTION public.submit_order_atomic(JSONB, JSONB) TO anon, authenticated;
