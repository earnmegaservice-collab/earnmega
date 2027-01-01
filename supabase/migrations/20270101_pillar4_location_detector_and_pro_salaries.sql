-- ============================================================================
-- HorPal Pillar 4: Location Detector & Pro Monthly USD Salaries Migration
-- Idempotent migration: safe to re-run multiple times.
--
-- NON-REGRESSION GUARANTEE:
-- - Leaves all Pillar 1, 2, 3, and Admin tables/columns untouched.
-- - Adds monthly USD pay ranges for all 21 services in public.service_catalog.
-- - Adds expected_monthly_pay_usd and preferred_payout_method to
--   public.service_applications.
-- ============================================================================

-- 1. Add monthly pay columns to public.service_catalog
ALTER TABLE public.service_catalog
  ADD COLUMN IF NOT EXISTS pro_monthly_pay_min_usd INTEGER NOT NULL DEFAULT 400;

ALTER TABLE public.service_catalog
  ADD COLUMN IF NOT EXISTS pro_monthly_pay_max_usd INTEGER NOT NULL DEFAULT 1200;

ALTER TABLE public.service_catalog
  ADD COLUMN IF NOT EXISTS pro_pay_cadence TEXT NOT NULL DEFAULT 'monthly';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'service_catalog_pro_monthly_pay_check'
      AND conrelid = 'public.service_catalog'::regclass
  ) THEN
    ALTER TABLE public.service_catalog
      ADD CONSTRAINT service_catalog_pro_monthly_pay_check
      CHECK (pro_monthly_pay_min_usd > 0 AND pro_monthly_pay_max_usd >= pro_monthly_pay_min_usd);
  END IF;
END $$;

-- 2. Populate authoritative monthly USD pay ranges for ALL 21 services
UPDATE public.service_catalog
SET
  pro_monthly_pay_min_usd = v.min_usd,
  pro_monthly_pay_max_usd = v.max_usd,
  pro_pay_cadence = 'monthly',
  updated_at = NOW()
FROM (
  VALUES
    -- Home & Family Care
    ('nanny-childcare', 350, 950),
    ('house-help-domestic', 300, 750),
    ('home-office-cleaning', 350, 900),
    ('private-chef-catering', 650, 1800),
    ('elderly-home-care', 400, 1100),
    -- Digital & Tech Pros
    ('web-app-dev', 1200, 3500),
    ('brand-logo-design', 650, 1800),
    ('social-media-ads', 700, 2000),
    ('video-editing-reels', 650, 1900),
    ('copywriting-cv', 500, 1400),
    ('virtual-assistant', 550, 1300),
    ('ai-automation', 1100, 3000),
    ('online-tutoring', 500, 1500),
    -- Repairs, Trades & Property
    ('home-repairs-tech', 550, 1500),
    ('handyman-home-repairs', 450, 1200),
    ('interior-painting', 500, 1400),
    -- Events, Beauty & Lifestyle
    ('event-photography', 700, 2200),
    ('makeup-hair-grooming', 450, 1300),
    ('event-decor-planning', 750, 2400),
    ('personal-fitness', 550, 1600),
    ('vip-chauffeur', 500, 1400)
) AS v(slug, min_usd, max_usd)
WHERE public.service_catalog.slug = v.slug;

-- 3. Add salary expectation & payout preference columns to public.service_applications
ALTER TABLE public.service_applications
  ADD COLUMN IF NOT EXISTS expected_monthly_pay_usd TEXT;

ALTER TABLE public.service_applications
  ADD COLUMN IF NOT EXISTS preferred_payout_method TEXT;

-- 4. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
