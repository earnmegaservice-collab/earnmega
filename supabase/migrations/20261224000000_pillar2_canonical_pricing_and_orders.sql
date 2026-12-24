-- =============================================================================
-- Prompt 2: Pillar 2 Canonical Pricing Reconciliation & Server-Authoritative Orders
-- Idempotent & non-destructive:
--   * Does NOT drop existing columns
--   * Does NOT overwrite creator_name attributions or existing product prices
--   * Adds price_updated_at tracking on public.pillar2_products
--   * Creates public.pillar2_orders for server-locked Paystack amounts & idempotency
-- =============================================================================

-- 1. Add price_updated_at column to public.pillar2_products if missing
ALTER TABLE public.pillar2_products
  ADD COLUMN IF NOT EXISTS price_updated_at TIMESTAMPTZ DEFAULT NOW();

-- 2. Safely normalize malformed prices / missing commission rates without touching creator_name
UPDATE public.pillar2_products
SET
  price_ghs = ROUND(price_ghs::numeric, 2),
  price_updated_at = COALESCE(price_updated_at, created_at, NOW())
WHERE price_ghs IS NOT NULL
  AND price_ghs <> ROUND(price_ghs::numeric, 2);

UPDATE public.pillar2_products
SET commission_rate = 0.50
WHERE commission_rate IS NULL
   OR commission_rate < 0
   OR commission_rate > 1;

-- 3. Align any legacy mirror columns ONLY if they exist on this environment
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pillar2_products' AND column_name = 'price'
  ) THEN
    EXECUTE 'UPDATE public.pillar2_products SET price = price_ghs WHERE price IS DISTINCT FROM price_ghs';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pillar2_products' AND column_name = 'sale_price'
  ) THEN
    EXECUTE 'UPDATE public.pillar2_products SET sale_price = price_ghs WHERE sale_price IS DISTINCT FROM price_ghs';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pillar2_products' AND column_name = 'commission_percent'
  ) THEN
    EXECUTE 'UPDATE public.pillar2_products SET commission_percent = ROUND(COALESCE(commission_rate, 0.50) * 100, 2) WHERE commission_percent IS DISTINCT FROM ROUND(COALESCE(commission_rate, 0.50) * 100, 2)';
  END IF;
END $$;

-- 4. Keep price_updated_at automatically updated when price_ghs or commission_rate changes
CREATE OR REPLACE FUNCTION public.touch_pillar2_product_price_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.price_ghs IS DISTINCT FROM OLD.price_ghs
     OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate THEN
    NEW.price_updated_at = NOW();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pillar2_products_price_updated ON public.pillar2_products;
CREATE TRIGGER trg_pillar2_products_price_updated
  BEFORE UPDATE ON public.pillar2_products
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_pillar2_product_price_updated_at();

-- 5. Create server-authoritative Pillar 2 orders table (locks expected Paystack amount & commission)
CREATE TABLE IF NOT EXISTS public.pillar2_orders (
  reference TEXT PRIMARY KEY,
  order_type TEXT NOT NULL CHECK (order_type IN ('product', 'license', 'renewal')),
  product_id TEXT,
  product_title TEXT,
  include_order_bump BOOLEAN NOT NULL DEFAULT FALSE,
  buyer_user_id UUID,
  buyer_email TEXT NOT NULL,
  buyer_name TEXT,
  buyer_phone TEXT,
  affiliate_ref TEXT,
  affiliate_user_id UUID,
  expected_amount_pesewas INTEGER NOT NULL CHECK (expected_amount_pesewas >= 100),
  expected_currency TEXT NOT NULL DEFAULT 'GHS',
  expected_commission_pesewas INTEGER NOT NULL DEFAULT 0 CHECK (expected_commission_pesewas >= 0),
  expected_commission_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  paid_amount_pesewas INTEGER,
  paid_currency TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'fulfilled', 'amount_mismatch', 'currency_mismatch', 'failed')),
  paystack_payload JSONB,
  fulfilled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pillar2_orders_status ON public.pillar2_orders(status);
CREATE INDEX IF NOT EXISTS idx_pillar2_orders_product_id ON public.pillar2_orders(product_id);
CREATE INDEX IF NOT EXISTS idx_pillar2_orders_buyer_email ON public.pillar2_orders(buyer_email);

ALTER TABLE public.pillar2_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pillar2_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pillar2_orders TO service_role;
