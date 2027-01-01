-- ============================================================================
-- HorPal Pillar 4: Category-First Concierge Marketplace, Match Preferences,
-- Post-Payment Address Flow & SEO Catalog Fix
-- Idempotent migration: safe to re-run multiple times.
--
-- NON-REGRESSION GUARANTEE:
-- - Leaves all Pillar 1, 2, 3, and Admin tables/columns untouched.
-- - Uses public.service_orders (live bookings table for Pillar 4).
-- - Adds updated_at on public.service_catalog so /sitemap.xml and SEO helpers
--   read live DB rows instead of silently falling back.
-- ============================================================================

-- 1. Upgrade public.service_catalog with category_group and updated_at
ALTER TABLE public.service_catalog
  ADD COLUMN IF NOT EXISTS category_group TEXT NOT NULL DEFAULT 'digital';

ALTER TABLE public.service_catalog
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'service_catalog_category_group_check'
      AND conrelid = 'public.service_catalog'::regclass
  ) THEN
    ALTER TABLE public.service_catalog
      ADD CONSTRAINT service_catalog_category_group_check
      CHECK (category_group IN ('home_care', 'digital', 'trades', 'events_lifestyle'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_service_catalog_category_group
  ON public.service_catalog (category_group, sort_order);

-- 2. Reclassify existing 16 services cleanly into the 4 Category Boxes
UPDATE public.service_catalog
SET category_group = 'digital',
    updated_at = NOW(),
    sort_order = CASE slug
      WHEN 'web-app-dev' THEN 1
      WHEN 'brand-logo-design' THEN 2
      WHEN 'social-media-ads' THEN 3
      WHEN 'video-editing-reels' THEN 4
      WHEN 'copywriting-cv' THEN 5
      WHEN 'virtual-assistant' THEN 6
      WHEN 'ai-automation' THEN 7
      WHEN 'online-tutoring' THEN 8
      ELSE sort_order
    END
WHERE slug IN (
  'web-app-dev', 'brand-logo-design', 'social-media-ads', 'video-editing-reels',
  'copywriting-cv', 'virtual-assistant', 'ai-automation', 'online-tutoring'
);

UPDATE public.service_catalog
SET category_group = 'home_care',
    updated_at = NOW(),
    sort_order = CASE slug
      WHEN 'home-office-cleaning' THEN 11
      WHEN 'private-chef-catering' THEN 12
      ELSE sort_order
    END
WHERE slug IN ('home-office-cleaning', 'private-chef-catering');

UPDATE public.service_catalog
SET category_group = 'trades',
    updated_at = NOW(),
    sort_order = 14
WHERE slug = 'home-repairs-tech';

UPDATE public.service_catalog
SET category_group = 'events_lifestyle',
    updated_at = NOW(),
    sort_order = CASE slug
      WHEN 'event-photography' THEN 17
      WHEN 'makeup-hair-grooming' THEN 18
      WHEN 'event-decor-planning' THEN 19
      WHEN 'personal-fitness' THEN 20
      WHEN 'vip-chauffeur' THEN 21
      ELSE sort_order
    END
WHERE slug IN (
  'event-photography', 'makeup-hair-grooming', 'event-decor-planning',
  'personal-fitness', 'vip-chauffeur'
);

-- 3. Upsert the 5 NEW flagship services (Total = 21 active services)
INSERT INTO public.service_catalog (
  slug, title, tagline, description, track, category, category_group, image_url,
  price_standard_ghs, price_pro_ghs, price_vip_ghs,
  turnaround_standard, turnaround_pro, turnaround_vip,
  deliverables_standard, deliverables_pro, deliverables_vip,
  addons, application_schema,
  supports_recurring, is_featured, is_active, sort_order, updated_at
)
VALUES
(
  'nanny-childcare',
  'Nanny & Childcare Specialist',
  'Vetted, warm, background-checked nannies for newborns, toddlers & school-age kids',
  'Hire trusted, identity-verified nannies matched precisely to your family preferences—age range, gender, live-in or daily live-out schedule, languages, CPR awareness, school runs, and meal prep—protected by HorPal Escrow and Free Re-Match.',
  'in_person',
  'Home & Family Care',
  'home_care',
  '/images/services/nanny-childcare.webp',
  350, 650, 1400,
  'One-Time / Weekend Care', 'Daily Live-Out Placement', 'Live-In Executive Nanny',
  '["Vetted Childcare Visit (Up to 8 Hrs)","Age-Appropriate Play & Supervision","Escrow & 4-Digit Arrival PIN"]'::jsonb,
  '["Matched Daily Live-Out Nanny Placement","ID, Address & Reference Screening","School Runs, Meals & Routine Support"]'::jsonb,
  '["Dedicated Live-In Executive Nanny Match","Newborn / Infant Specialist Option","Priority Free Replacement Guarantee"]'::jsonb,
  '[{"id":"cpr_verified","label":"First-Aid / CPR Aware Match","price_ghs":90,"description":"Prioritize nannies with childcare first-aid training"},{"id":"weekend_overnight","label":"Weekend / Evening Standby","price_ghs":140,"description":"Extended care coverage for late shifts or travel"}]'::jsonb,
  '[{"key":"child_age_groups","label":"Age Groups You Care For","type":"select","required":true,"options":["Newborn & Infants (0–12m)","Toddlers (1–3 yrs)","School Age (4–12 yrs)","All Ages"]},{"key":"arrangement","label":"Preferred Arrangement","type":"select","required":true,"options":["Live-In","Daily Live-Out","Part-Time / Weekends","All Arrangements"]},{"key":"cpr_first_aid","label":"First-Aid / CPR Training?","type":"select","required":true,"options":["Yes — Certified","Basic Awareness","No"]},{"key":"languages_spoken","label":"Languages Spoken","type":"text","required":true,"placeholder":"e.g. English, Twi, French"}]'::jsonb,
  TRUE, TRUE, TRUE, 9, NOW()
),
(
  'house-help-domestic',
  'Trusted House Help & Domestic Manager',
  'Reliable live-in or daily house helpers for cleaning, laundry, cooking & home care',
  'Get matched with thoroughly vetted domestic helpers and household managers tailored to your schedule, cooking style, laundry needs, pet-friendliness, and language preferences—with 100% escrow protection and 4-digit Safe-Handshake PINs.',
  'in_person',
  'Home & Family Care',
  'home_care',
  '/images/services/house-help-domestic.webp',
  280, 550, 1200,
  'Single-Day Reset', 'Daily Live-Out Placement', 'Live-In Household Manager',
  '["Full-Day Domestic Help Visit","Cleaning, Tidying & Dishwashing","ID-Verified Arrival with Safe PIN"]'::jsonb,
  '["Matched Daily Live-Out House Help","Laundry, Ironing & Meal Prep Option","Background & Reference Screening"]'::jsonb,
  '["Dedicated Live-In Domestic Manager","Full Household Upkeep & Errands","Priority Replacement Warranty Ready"]'::jsonb,
  '[{"id":"cooking_included","label":"Add Home Cooking Specialty","price_ghs":95,"description":"Match with helpers experienced in local & continental meals"},{"id":"pet_friendly_match","label":"Pet-Friendly Home Match","price_ghs":60,"description":"Comfort & care around dogs or cats"}]'::jsonb,
  '[{"key":"duties_offered","label":"Domestic Duties Offered","type":"text","required":true,"placeholder":"e.g. Deep cleaning, laundry, ironing, family cooking, groceries"},{"key":"arrangement","label":"Preferred Arrangement","type":"select","required":true,"options":["Live-In","Daily Live-Out","Part-Time / Weekends","Flexible"]},{"key":"cooking_skills","label":"Cooking Capability","type":"select","required":true,"options":["Local & Continental Dishes","Local Dishes Only","Light Meals / Prep Only","No Cooking"]},{"key":"references_ready","label":"Verifiable Past Employer Reference?","type":"select","required":true,"options":["Yes — 2+ References","Yes — 1 Reference","In Progress"]}]'::jsonb,
  TRUE, TRUE, TRUE, 10, NOW()
),
(
  'elderly-home-care',
  'Elderly & Companion Home Care',
  'Compassionate, dignified in-home care, companionship & daily living support for seniors',
  'Ensure peace of mind for aging parents or loved ones with vetted, patient home care companions offering mobility support, medication reminders, nutritious meal prep, gentle housekeeping, and overnight watch—ideal for local families and diaspora bookings.',
  'in_person',
  'Home & Family Care',
  'home_care',
  '/images/services/elderly-home-care.webp',
  380, 750, 1600,
  'Single Companion Shift', 'Daily Live-Out Caregiver', 'Live-In / Overnight Care',
  '["Vetted Companion Visit (Up to 8 Hrs)","Companionship, Meals & Mobility Support","Family Update Summary via WhatsApp"]'::jsonb,
  '["Matched Daily Live-Out Caregiver","Medication Reminders & Vital Checks","Light Housekeeping & Errands"]'::jsonb,
  '["Dedicated Live-In Senior Care Companion","Overnight Watch & Priority Support","Free Re-Match & Replacement Protection"]'::jsonb,
  '[{"id":"family_updates","label":"Daily Diaspora Family Photo/Text Report","price_ghs":70,"description":"Scheduled peace-of-mind check-ins for family abroad"},{"id":"mobility_specialist","label":"Mobility / Post-Surgery Support Tier","price_ghs":150,"description":"Match with caregivers experienced in physical assistance"}]'::jsonb,
  '[{"key":"care_experience","label":"Senior Care Experience","type":"select","required":true,"options":["Licensed Nurse / HCA","Trained Caregiver (3+ yrs)","Companion & Home Care (2+ yrs)"]},{"key":"overnight_ready","label":"Available for Overnight / Live-In Shifts?","type":"select","required":true,"options":["Yes — Live-In","Yes — Overnight Shifts","Daytime Only"]},{"key":"skills_certs","label":"Certifications & Key Skills","type":"text","required":true,"placeholder":"e.g. BP/sugar monitoring, dementia care, CPR, mobility support"}]'::jsonb,
  TRUE, TRUE, TRUE, 13, NOW()
),
(
  'handyman-home-repairs',
  'Handyman, Carpentry & Home Repairs',
  'Precision carpentry, door locks, shelving, TV mounting, furniture assembly & fixes',
  'Book reliable multi-skill technicians and master carpenters for cabinetry, door and lock repairs, curtain rods, TV wall mounting, flat-pack assembly, silicone sealing, and everyday property upkeep—clean finish guaranteed.',
  'in_person',
  'Repairs, Trades & Property',
  'trades',
  '/images/services/handyman-home-repairs.webp',
  180, 360, 720,
  'Quick Fix (1–2 Tasks)', 'Half-Day Handyman (4 Hrs)', 'Full-Day Carpentry & Punch List',
  '["Single Task Repair or Mounting","Clean Work Area & Tool Kit","30-Day Workmanship Assurance"]'::jsonb,
  '["Up to 4 Hours Multi-Task Repairs","Doors, Hinges, Locks & Shelving","60-Day Workmanship Assurance"]'::jsonb,
  '["Full-Day Master Carpenter / Crew","Bespoke Woodwork, Cabinets & Property Punch List","Priority Same-Day Option"]'::jsonb,
  '[{"id":"same_day_dispatch","label":"Same-Day Urgent Dispatch","price_ghs":100,"description":"Priority technician arrival today"},{"id":"materials_pickup","label":"Hardware & Materials Errand","price_ghs":80,"description":"Technician picks up screws, brackets, or hinges (receipt billed transparently)"}]'::jsonb,
  '[{"key":"core_skills","label":"Primary Handyman / Carpentry Skills","type":"text","required":true,"placeholder":"e.g. Carpentry, TV mounting, locks, doors, furniture assembly, tiling"},{"key":"tools_owned","label":"Power Tools Carried","type":"text","required":true,"placeholder":"e.g. Cordless drill, laser level, saw, stud finder, full hand kit"},{"key":"years_trade","label":"Years in Trade","type":"number","required":true,"placeholder":"e.g. 5"}]'::jsonb,
  FALSE, TRUE, TRUE, 15, NOW()
),
(
  'interior-painting',
  'Interior Painting & Property Refresh',
  'Razor-sharp walls, ceilings, accent finishes, plaster patching & spotless cleanup',
  'Refresh apartments, villas, offices, and rental turnovers with vetted professional painters delivering flawless surface preparation, crack filling, low-odor satin or matte finishes, full floor masking, and spotless cleanup.',
  'in_person',
  'Repairs, Trades & Property',
  'trades',
  '/images/services/interior-painting.webp',
  450, 950, 1900,
  'Single Room / Accent Wall', '2–3 Bedroom Apartment', 'Full Villa / Commercial Refresh',
  '["1 Room or Feature Accent Wall","Surface Prep, Tape Masking & 2 Coats","Drop-Cloth Protection & Cleanup"]'::jsonb,
  '["2–3 Bedroom Living Space Repaint","Minor Crack Filling & Priming","Crisp Trim, Ceilings & Full Cleanup"]'::jsonb,
  '["Full Villa, Penthouse or Office Floor","Dedicated Multi-Painter Crew","Color Consultation & Priority Schedule"]'::jsonb,
  '[{"id":"color_consult","label":"Designer Color Palette Consultation","price_ghs":110,"description":"Curated satin/matte finish recommendations before painting"},{"id":"minor_plaster","label":"Deep Wall Skimming & Damp Treatment","price_ghs":220,"description":"Prep rough walls before final coats"}]'::jsonb,
  '[{"key":"painting_specialties","label":"Painting & Finishing Specialties","type":"text","required":true,"placeholder":"e.g. Satin/matte interiors, textured walls, exteriors, skimming, wallpaper"},{"key":"crew_size","label":"Solo or Painting Crew?","type":"select","required":true,"options":["Solo Painter","2–3 Person Crew","4+ Person Crew"]},{"key":"portfolio_url","label":"Before/After Photos Link","type":"url","placeholder":"https://instagram.com/..."}]'::jsonb,
  FALSE, TRUE, TRUE, 16, NOW()
)
ON CONFLICT (slug) DO UPDATE SET
  title = EXCLUDED.title,
  tagline = EXCLUDED.tagline,
  description = EXCLUDED.description,
  track = EXCLUDED.track,
  category = EXCLUDED.category,
  category_group = EXCLUDED.category_group,
  image_url = EXCLUDED.image_url,
  price_standard_ghs = EXCLUDED.price_standard_ghs,
  price_pro_ghs = EXCLUDED.price_pro_ghs,
  price_vip_ghs = EXCLUDED.price_vip_ghs,
  turnaround_standard = EXCLUDED.turnaround_standard,
  turnaround_pro = EXCLUDED.turnaround_pro,
  turnaround_vip = EXCLUDED.turnaround_vip,
  deliverables_standard = EXCLUDED.deliverables_standard,
  deliverables_pro = EXCLUDED.deliverables_pro,
  deliverables_vip = EXCLUDED.deliverables_vip,
  addons = EXCLUDED.addons,
  application_schema = EXCLUDED.application_schema,
  supports_recurring = EXCLUDED.supports_recurring,
  is_featured = EXCLUDED.is_featured,
  is_active = TRUE,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();

-- 4. Upgrade public.service_orders with Match Preferences & Post-Payment Dispatch Columns
ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS match_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS selected_addons JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS exact_address TEXT;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS landmark_notes TEXT;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS preferred_start_date TEXT;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS preferred_time_window TEXT;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS details_completed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS match_score INT NOT NULL DEFAULT 100;

-- 5. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
