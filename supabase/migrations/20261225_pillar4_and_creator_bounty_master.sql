-- ============================================================================
-- HorPal Multi-Billion-Dollar Expansion Pack
-- Pillar 4 (HorPal Services Marketplace) + Viral Creator Bounty (GH₵ 20,000)
-- Idempotent Migration: Safe to re-run multiple times in Supabase SQL Editor.
--
-- NON-REGRESSION GUARANTEE:
-- - Does NOT modify profiles, has_paid_global_chat, has_paid_pillar2,
--   has_paid_pillar3, or any Pillar 1/2/3 entitlement column or table.
-- - Does NOT modify trg_enforce_profiles_entitlement_integrity or
--   trg_enforce_profiles_safe_space_integrity.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. STRICTLY ISOLATED PILLAR 4 USERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pillar4_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  detected_country_code TEXT,
  detected_country_name TEXT,
  phone_whatsapp TEXT,
  saved_address TEXT,
  referral_code TEXT UNIQUE,
  referred_by_code TEXT,
  is_approved_provider BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pillar4_users_email ON public.pillar4_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_pillar4_users_country ON public.pillar4_users (detected_country_code);

-- Prevent clients from self-escalating provider/suspension flags
CREATE OR REPLACE FUNCTION public.trg_protect_pillar4_user_flags()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') = 'authenticated' THEN
    NEW.is_approved_provider := OLD.is_approved_provider;
    NEW.is_suspended := OLD.is_suspended;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_pillar4_user_flags ON public.pillar4_users;
CREATE TRIGGER protect_pillar4_user_flags
  BEFORE UPDATE ON public.pillar4_users
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_pillar4_user_flags();

-- ----------------------------------------------------------------------------
-- 2. SERVICE CATALOG (16 Flagship Services)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('digital', 'in_person')),
  category TEXT NOT NULL,
  image_url TEXT NOT NULL,
  price_standard_ghs INT NOT NULL CHECK (price_standard_ghs > 0),
  price_pro_ghs INT NOT NULL CHECK (price_pro_ghs > 0),
  price_vip_ghs INT NOT NULL CHECK (price_vip_ghs > 0),
  turnaround_standard TEXT NOT NULL,
  turnaround_pro TEXT NOT NULL,
  turnaround_vip TEXT NOT NULL,
  deliverables_standard JSONB NOT NULL DEFAULT '[]'::jsonb,
  deliverables_pro JSONB NOT NULL DEFAULT '[]'::jsonb,
  deliverables_vip JSONB NOT NULL DEFAULT '[]'::jsonb,
  addons JSONB NOT NULL DEFAULT '[]'::jsonb,
  application_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  supports_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. POWER BUNDLES (-15% Suites)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_bundles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  image_url TEXT,
  included_service_slugs TEXT[] NOT NULL DEFAULT '{}',
  discount_percent INT NOT NULL DEFAULT 15 CHECK (discount_percent BETWEEN 1 AND 80),
  bundle_price_ghs INT NOT NULL CHECK (bundle_price_ghs > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. GLOBAL COUNTRIES (~195 Countries, 50/50 In-Person Switchboard)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_countries (
  country_code TEXT PRIMARY KEY,
  country_name TEXT NOT NULL,
  flag_emoji TEXT NOT NULL DEFAULT '🌍',
  continent TEXT NOT NULL DEFAULT 'Global',
  digital_available BOOLEAN NOT NULL DEFAULT TRUE,
  in_person_available BOOLEAN NOT NULL DEFAULT FALSE,
  waitlist_count INT NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 5. APPROVED SPECIALISTS / PROVIDERS
--    NOTE: phone_whatsapp & email are NEVER exposed publicly via RLS.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  application_id UUID,
  full_name TEXT NOT NULL,
  display_title TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  avatar_url TEXT,
  bio TEXT,
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  city TEXT NOT NULL,
  phone_whatsapp TEXT,
  email TEXT,
  service_slugs TEXT[] NOT NULL DEFAULT '{}',
  languages TEXT[] NOT NULL DEFAULT ARRAY['English'],
  badges TEXT[] NOT NULL DEFAULT ARRAY['ID Verified'],
  portfolio_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  completed_jobs INT NOT NULL DEFAULT 0,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_providers_country ON public.service_providers (country_code);
CREATE INDEX IF NOT EXISTS idx_service_providers_slugs ON public.service_providers USING GIN (service_slugs);

-- ----------------------------------------------------------------------------
-- 6. PROVIDER APPLICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service_slug TEXT NOT NULL,
  service_title TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('digital', 'in_person')),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_whatsapp TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  city TEXT NOT NULL,
  years_experience INT NOT NULL DEFAULT 1,
  bio TEXT NOT NULL,
  portfolio_or_id_url TEXT,
  avatar_url TEXT,
  service_specific_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_applications_status ON public.service_applications (status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. SERVICE ORDERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_email TEXT NOT NULL,
  customer_name TEXT,
  service_slug TEXT,
  service_title TEXT NOT NULL,
  bundle_slug TEXT,
  track TEXT NOT NULL CHECK (track IN ('digital', 'in_person')),
  package_tier TEXT NOT NULL CHECK (package_tier IN ('standard', 'pro', 'vip')),
  booking_frequency TEXT NOT NULL DEFAULT 'one_time' CHECK (booking_frequency IN ('one_time', 'weekly', 'monthly')),
  selected_addons JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_gender TEXT NOT NULL DEFAULT 'any' CHECK (preferred_gender IN ('male', 'female', 'any')),
  preferred_language TEXT NOT NULL DEFAULT 'English',
  service_country_code TEXT,
  service_country_name TEXT,
  service_city TEXT,
  preferred_date TEXT,
  preferred_time_slot TEXT,
  urgency TEXT NOT NULL DEFAULT 'standard',
  project_notes TEXT,
  is_gift_or_family_booking BOOLEAN NOT NULL DEFAULT FALSE,
  recipient_name TEXT,
  recipient_phone TEXT,
  gift_note TEXT,
  promo_code TEXT,
  discount_ghs INT NOT NULL DEFAULT 0,
  total_ghs INT NOT NULL CHECK (total_ghs > 0),
  paystack_reference TEXT UNIQUE,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
  paid_at TIMESTAMPTZ,
  intake_completed BOOLEAN NOT NULL DEFAULT FALSE,
  contact_phone_whatsapp TEXT,
  contact_channel TEXT DEFAULT 'whatsapp',
  street_address TEXT,
  digital_address_or_landmark TEXT,
  arrival_instructions TEXT,
  emergency_contact TEXT,
  reference_links TEXT,
  start_pin TEXT,
  completion_pin TEXT,
  delivery_proof_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_provider_id UUID REFERENCES public.service_providers(id) ON DELETE SET NULL,
  fulfillment_status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (fulfillment_status IN ('awaiting_payment', 'awaiting_intake', 'matching_pro', 'pro_assigned', 'in_progress', 'completed', 'cancelled', 'refunded')),
  rematch_requested BOOLEAN NOT NULL DEFAULT FALSE,
  rematch_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_orders_customer ON public.service_orders (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_orders_status ON public.service_orders (payment_status, fulfillment_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. ORDER PRIVATE CHAT MESSAGES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_order_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.service_orders(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'provider', 'admin')),
  body TEXT NOT NULL,
  attachment_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_order_messages_order ON public.service_order_messages (order_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 9. REVIEWS, FAVORITES, PROMOS, WAITLIST & CUSTOM QUOTES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.service_orders(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id UUID REFERENCES public.service_providers(id) ON DELETE SET NULL,
  service_slug TEXT,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.service_favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service_slug TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, service_slug)
);

CREATE TABLE IF NOT EXISTS public.service_promo_codes (
  code TEXT PRIMARY KEY,
  discount_percent INT NOT NULL CHECK (discount_percent BETWEEN 1 AND 80),
  max_uses INT,
  current_uses INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.service_country_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  service_slug TEXT NOT NULL DEFAULT 'all',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (email, country_code, service_slug)
);

CREATE TABLE IF NOT EXISTS public.service_custom_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_whatsapp TEXT NOT NULL,
  country_name TEXT,
  service_summary TEXT NOT NULL,
  budget_range TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'contacted', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 10. VIRAL CREATOR BOUNTY TABLES (GH₵ 20,000 for 1,000,000 Views)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.creator_bounty_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_whatsapp TEXT NOT NULL,
  primary_platform TEXT NOT NULL CHECK (primary_platform IN ('tiktok', 'instagram', 'youtube', 'facebook', 'x')),
  handle TEXT NOT NULL,
  country_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS public.creator_bounty_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES public.creator_bounty_registrations(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_code TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok', 'instagram', 'youtube', 'facebook', 'x')),
  video_url TEXT NOT NULL,
  canonical_video_url TEXT NOT NULL UNIQUE,
  creator_handle TEXT NOT NULL,
  reported_views BIGINT NOT NULL CHECK (reported_views >= 100000),
  reported_likes BIGINT NOT NULL DEFAULT 0,
  reported_comments BIGINT NOT NULL DEFAULT 0,
  milestone_tier TEXT NOT NULL DEFAULT '1m_grand_prize'
    CHECK (milestone_tier IN ('100k_badge', '500k_spotlight', '1m_grand_prize')),
  reward_amount_ghs INT NOT NULL DEFAULT 20000,
  analytics_proof_path TEXT NOT NULL,
  payout_method TEXT NOT NULL CHECK (payout_method IN ('momo', 'bank_transfer', 'wise_international')),
  payout_details_encrypted_or_private TEXT NOT NULL,
  video_published_at DATE,
  ownership_code_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_audit'
    CHECK (status IN ('pending_audit', 'under_review', 'verified_winner', 'paid', 'rejected')),
  fraud_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  admin_notes TEXT,
  payout_reference TEXT,
  reviewed_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creator_bounty_claims_status ON public.creator_bounty_claims (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_bounty_claims_user ON public.creator_bounty_claims (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. STORAGE BUCKETS (PRIVATE bounty-proofs + PUBLIC service-assets)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('bounty-proofs', 'bounty-proofs', FALSE, 26214400)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('service-assets', 'service-assets', TRUE, 10485760)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

-- Storage policies (idempotent drop + create)
DROP POLICY IF EXISTS "bounty_proofs_insert_own" ON storage.objects;
CREATE POLICY "bounty_proofs_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'bounty-proofs' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "bounty_proofs_select_own" ON storage.objects;
CREATE POLICY "bounty_proofs_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'bounty-proofs' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "service_assets_public_read" ON storage.objects;
CREATE POLICY "service_assets_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'service-assets');

DROP POLICY IF EXISTS "service_assets_auth_insert" ON storage.objects;
CREATE POLICY "service_assets_auth_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'service-assets' AND auth.uid()::text = (storage.foldername(name))[1]);

-- ----------------------------------------------------------------------------
-- 12. STRICT ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.pillar4_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_country_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_custom_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_bounty_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_bounty_claims ENABLE ROW LEVEL SECURITY;

-- pillar4_users: own row only
DROP POLICY IF EXISTS "p4_users_select_own" ON public.pillar4_users;
CREATE POLICY "p4_users_select_own" ON public.pillar4_users FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "p4_users_insert_own" ON public.pillar4_users;
CREATE POLICY "p4_users_insert_own" ON public.pillar4_users FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "p4_users_update_own" ON public.pillar4_users;
CREATE POLICY "p4_users_update_own" ON public.pillar4_users FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Public read-only catalog, bundles, countries
DROP POLICY IF EXISTS "service_catalog_public_read" ON public.service_catalog;
CREATE POLICY "service_catalog_public_read" ON public.service_catalog FOR SELECT TO anon, authenticated USING (is_active = TRUE);

DROP POLICY IF EXISTS "service_bundles_public_read" ON public.service_bundles;
CREATE POLICY "service_bundles_public_read" ON public.service_bundles FOR SELECT TO anon, authenticated USING (is_active = TRUE);

DROP POLICY IF EXISTS "service_countries_public_read" ON public.service_countries;
CREATE POLICY "service_countries_public_read" ON public.service_countries FOR SELECT TO anon, authenticated USING (TRUE);

-- service_providers: strictly block public access to phone_whatsapp/email (only own row direct; marketplace uses server API)
DROP POLICY IF EXISTS "service_providers_select_own" ON public.service_providers;
CREATE POLICY "service_providers_select_own" ON public.service_providers FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- service_applications: own rows only
DROP POLICY IF EXISTS "service_apps_select_own" ON public.service_applications;
CREATE POLICY "service_apps_select_own" ON public.service_applications FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "service_apps_insert_own" ON public.service_applications;
CREATE POLICY "service_apps_insert_own" ON public.service_applications FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- service_orders: customer (or assigned provider) read own only; writes go through server API
DROP POLICY IF EXISTS "service_orders_select_participant" ON public.service_orders;
CREATE POLICY "service_orders_select_participant" ON public.service_orders
  FOR SELECT TO authenticated
  USING (
    auth.uid() = customer_id
    OR EXISTS (
      SELECT 1 FROM public.service_providers sp
      WHERE sp.id = service_orders.assigned_provider_id AND sp.user_id = auth.uid()
    )
  );

-- service_order_messages: participants only
DROP POLICY IF EXISTS "service_order_msgs_select_participant" ON public.service_order_messages;
CREATE POLICY "service_order_msgs_select_participant" ON public.service_order_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.service_orders so
      WHERE so.id = service_order_messages.order_id
        AND (
          so.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_providers sp
            WHERE sp.id = so.assigned_provider_id AND sp.user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "service_order_msgs_insert_participant" ON public.service_order_messages;
CREATE POLICY "service_order_msgs_insert_participant" ON public.service_order_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1 FROM public.service_orders so
      WHERE so.id = service_order_messages.order_id
        AND (
          so.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_providers sp
            WHERE sp.id = so.assigned_provider_id AND sp.user_id = auth.uid()
          )
        )
    )
  );

-- service_reviews: public read, owner insert
DROP POLICY IF EXISTS "service_reviews_public_read" ON public.service_reviews;
CREATE POLICY "service_reviews_public_read" ON public.service_reviews FOR SELECT TO anon, authenticated USING (TRUE);
DROP POLICY IF EXISTS "service_reviews_insert_own" ON public.service_reviews;
CREATE POLICY "service_reviews_insert_own" ON public.service_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid() = customer_id);

-- service_favorites: owner only
DROP POLICY IF EXISTS "service_favorites_own_all" ON public.service_favorites;
CREATE POLICY "service_favorites_own_all" ON public.service_favorites FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- service_promo_codes: server-side only (no public/client direct read)
DROP POLICY IF EXISTS "service_promo_codes_deny_all" ON public.service_promo_codes;
CREATE POLICY "service_promo_codes_deny_all" ON public.service_promo_codes FOR SELECT TO anon, authenticated USING (FALSE);

-- service_country_waitlist & service_custom_quotes: insert own / view own
DROP POLICY IF EXISTS "service_waitlist_select_own" ON public.service_country_waitlist;
CREATE POLICY "service_waitlist_select_own" ON public.service_country_waitlist FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "service_waitlist_insert_any" ON public.service_country_waitlist;
CREATE POLICY "service_waitlist_insert_any" ON public.service_country_waitlist FOR INSERT TO anon, authenticated WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_quotes_select_own" ON public.service_custom_quotes;
CREATE POLICY "service_quotes_select_own" ON public.service_custom_quotes FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "service_quotes_insert_any" ON public.service_custom_quotes;
CREATE POLICY "service_quotes_insert_any" ON public.service_custom_quotes FOR INSERT TO anon, authenticated WITH CHECK (TRUE);

-- creator_bounty_registrations: owner only
DROP POLICY IF EXISTS "bounty_reg_select_own" ON public.creator_bounty_registrations;
CREATE POLICY "bounty_reg_select_own" ON public.creator_bounty_registrations FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "bounty_reg_insert_own" ON public.creator_bounty_registrations;
CREATE POLICY "bounty_reg_insert_own" ON public.creator_bounty_registrations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "bounty_reg_update_own" ON public.creator_bounty_registrations;
CREATE POLICY "bounty_reg_update_own" ON public.creator_bounty_registrations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- creator_bounty_claims: owner SELECT only (payout details NEVER exposed publicly; writes via server API)
DROP POLICY IF EXISTS "bounty_claims_select_own" ON public.creator_bounty_claims;
CREATE POLICY "bounty_claims_select_own" ON public.creator_bounty_claims FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 13. ENABLE SUPABASE REALTIME FOR ORDERS & ORDER CHAT
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_orders;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_order_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_order_messages;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
