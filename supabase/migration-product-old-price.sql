-- ==============================================================================
-- TRION.WEAR.OFF — Product Sale / Old Price (Solde) Migration
-- Target: PostgreSQL 15+ / Supabase (SQL Editor)
-- Properties: 100% IDEMPOTENT (Safe to re-run), Non-destructive (Preserves data)
-- ==============================================================================

-- 1. Add optional old_price column to products
--    - base_price = current selling price (e.g. 2800)
--    - old_price  = crossed-out price before discount (e.g. 3000), or NULL if no sale
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS old_price NUMERIC(10, 2);

-- Ensure check constraint allows NULL or non-negative numbers
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_products_old_price_non_negative'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_old_price_non_negative
      CHECK (old_price IS NULL OR old_price >= 0);
  END IF;
END $$;

-- 2. Reload PostgREST schema cache so API sees old_price immediately
NOTIFY pgrst, 'reload schema';
