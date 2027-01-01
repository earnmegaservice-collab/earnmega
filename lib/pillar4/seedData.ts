// Canonical Seed Catalog for Pillar 4 (HorPal Services Marketplace):
// - 21 Flagship Services across 4 Category Boxes (8 Digital Worldwide + 13 In-Person Local)
// - 3 High-Converting Power Bundles (Save 15%)
// - ~195 World Countries (50/50 split on In-Person availability; 100% live on Digital)
// - Starter Promo Codes (HORPAL10, VIP15)

import { countries } from 'countries-list';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CategoryGroupId } from './categories';

export interface ApplicationQuestion {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'number' | 'url';
  required?: boolean;
  placeholder?: string;
  options?: string[];
}

export interface ServiceAddon {
  id: string;
  label: string;
  price_ghs: number;
  description: string;
}

export interface SeedServiceItem {
  slug: string;
  title: string;
  tagline: string;
  description: string;
  track: 'digital' | 'in_person';
  category: string;
  category_group: CategoryGroupId;
  image_url: string;
  price_standard_ghs: number;
  price_pro_ghs: number;
  price_vip_ghs: number;
  turnaround_standard: string;
  turnaround_pro: string;
  turnaround_vip: string;
  deliverables_standard: string[];
  deliverables_pro: string[];
  deliverables_vip: string[];
  addons: ServiceAddon[];
  application_schema: ApplicationQuestion[];
  supports_recurring: boolean;
  pro_monthly_pay_min_usd: number;
  pro_monthly_pay_max_usd: number;
  pro_pay_cadence: 'monthly';
  is_featured: boolean;
  sort_order: number;
}

export const SEED_SERVICES: SeedServiceItem[] = [
  // ===================== 8 REMOTE DIGITAL SERVICES (WORLDWIDE) =====================
  {
    slug: 'web-app-dev',
    title: 'Website & App Engineering',
    tagline: 'Bespoke high-converting websites, web apps & mobile MVPs',
    description:
      'Hire vetted full-stack engineers to architect blazing-fast landing pages, e-commerce stores, SaaS platforms, or custom mobile apps with clean responsive code and payment integration.',
    track: 'digital',
    category: 'Tech & Engineering',
    category_group: 'digital',
    image_url: '/images/services/web-app-dev.webp',
    price_standard_ghs: 450,
    price_pro_ghs: 950,
    price_vip_ghs: 1800,
    turnaround_standard: '5–7 Days',
    turnaround_pro: '4–5 Days',
    turnaround_vip: '48–72 Hours',
    deliverables_standard: ['1–3 Responsive Pages', 'Mobile-Optimized UI', 'Contact Form & SEO Basics'],
    deliverables_pro: ['Full Multi-Page Website or Store', 'Payment & CMS Integration', 'Speed & SEO Optimization'],
    deliverables_vip: ['Custom Web App / MVP Architecture', 'Auth, Database & Admin Dashboard', 'Priority Launch Support'],
    addons: [
      { id: 'express_48h', label: 'Express Priority Sprint', price_ghs: 250, description: 'Dedicated fast-track engineering' },
      { id: 'seo_suite', label: 'Technical SEO & Analytics Pack', price_ghs: 120, description: 'Schema markup, sitemap & tracking' },
      { id: 'copy_polish', label: 'Conversion Copywriting Polish', price_ghs: 150, description: 'Headline & CTA optimization' },
    ],
    application_schema: [
      { key: 'tech_stack', label: 'Primary Tech Stack', type: 'text', required: true, placeholder: 'e.g. Next.js, React Native, Node.js, Python' },
      { key: 'github_or_live_url', label: 'GitHub or Best Live Site URL', type: 'url', required: true, placeholder: 'https://github.com/yourhandle' },
      { key: 'build_specialties', label: 'Specialization', type: 'select', required: true, options: ['Full-Stack Web Apps', 'E-Commerce / Shopify', 'Mobile Apps (iOS/Android)', 'Landing Pages & UI'] },
      { key: 'preferred_cms_or_cloud', label: 'Deployment & Payment Experience', type: 'text', placeholder: 'e.g. Paystack, Stripe, AWS, Postgres' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 1200,
    pro_monthly_pay_max_usd: 3500,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 1,
  },
  {
    slug: 'brand-logo-design',
    title: 'Logo & Luxury Brand Identity',
    tagline: 'Iconic emblems, brand books & social identity kits',
    description:
      'Command instant credibility with original luxury logos, typography pairings, color systems, business card templates, and full social launch graphics handcrafted by elite brand directors.',
    track: 'digital',
    category: 'Design & Creative',
    category_group: 'digital',
    image_url: '/images/services/brand-logo-design.webp',
    price_standard_ghs: 180,
    price_pro_ghs: 380,
    price_vip_ghs: 750,
    turnaround_standard: '3–4 Days',
    turnaround_pro: '2–3 Days',
    turnaround_vip: '24–36 Hours',
    deliverables_standard: ['2 Original Logo Concepts', 'PNG/JPG High-Res Files', '2 Revision Rounds'],
    deliverables_pro: ['4 Logo Concepts + Vector Source', 'Color Palette & Font Guide', 'Social Media Avatar & Banner Kit'],
    deliverables_vip: ['Full Luxury Brand Style Guide', 'Stationery, Pitch Deck & Packaging Mockups', 'Unlimited Revisions (14 Days)'],
    addons: [
      { id: 'express_24h', label: '24-Hour Express Delivery', price_ghs: 100, description: 'First concepts within 24 hours' },
      { id: 'brand_cards', label: 'Print-Ready Business Card & Letterhead', price_ghs: 90, description: 'CMYK press-ready files' },
      { id: 'motion_logo', label: 'Animated 3D Logo Intro', price_ghs: 160, description: '4K transparent video reveal' },
    ],
    application_schema: [
      { key: 'design_tools', label: 'Design Software', type: 'text', required: true, placeholder: 'e.g. Illustrator, Figma, Photoshop' },
      { key: 'behance_or_portfolio', label: 'Behance / Dribbble / IG Portfolio', type: 'url', required: true, placeholder: 'https://behance.net/...' },
      { key: 'style_strength', label: 'Strongest Visual Style', type: 'select', required: true, options: ['Minimal Luxury', 'Bold Streetwear / Modern', 'Corporate / FinTech', 'Mascot / Illustrative'] },
      { key: 'source_files_confirmed', label: 'Do you deliver AI/SVG/EPS vectors?', type: 'select', required: true, options: ['Yes — always', 'Yes — on Pro/VIP'] },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 650,
    pro_monthly_pay_max_usd: 1800,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 2,
  },
  {
    slug: 'social-media-ads',
    title: 'Social Media & Viral Ads Growth',
    tagline: 'Paid Meta/TikTok ads, content calendars & growth sprints',
    description:
      'Turn followers into paying clients with high-ROAS Meta, TikTok, and Google ad campaigns paired with scroll-stopping creative direction and weekly analytics optimization.',
    track: 'digital',
    category: 'Marketing & Growth',
    category_group: 'digital',
    image_url: '/images/services/social-media-ads.webp',
    price_standard_ghs: 250,
    price_pro_ghs: 550,
    price_vip_ghs: 1100,
    turnaround_standard: '3–5 Days',
    turnaround_pro: '2–3 Days',
    turnaround_vip: 'Same-Day Kickoff',
    deliverables_standard: ['Account Audit & Content Plan', '7 Post Concepts & Captions', 'Hashtag & Posting Schedule'],
    deliverables_pro: ['Meta/TikTok Ad Funnel Setup', '15 High-Converting Creatives', 'Audience Targeting & Weekly Report'],
    deliverables_vip: ['Full Multi-Platform Growth Management', '30 Creatives + Ad Split-Testing', 'Dedicated Growth Strategist Call'],
    addons: [
      { id: 'ad_copy_pack', label: '10 Extra Viral Ad Hooks', price_ghs: 90, description: 'Battle-tested scripts for Reels/TikTok' },
      { id: 'competitor_teardown', label: 'Competitor Ad Teardown PDF', price_ghs: 110, description: 'Actionable spy report on top 5 rivals' },
    ],
    application_schema: [
      { key: 'ad_platforms', label: 'Ad Platforms Managed', type: 'text', required: true, placeholder: 'e.g. Meta Ads, TikTok Ads, Google Ads' },
      { key: 'highest_roas_case', label: 'Best Campaign Result / Case Study', type: 'textarea', required: true, placeholder: 'Share real metrics (ad spend, leads, sales)' },
      { key: 'content_creation', label: 'Do you design/edit ad creatives too?', type: 'select', required: true, options: ['Yes — graphics & short video', 'Strategy & media buying only'] },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 700,
    pro_monthly_pay_max_usd: 2000,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 3,
  },
  {
    slug: 'video-editing-reels',
    title: 'Cinematic Video Editing & Reels',
    tagline: 'Retention-engineered TikToks, Reels, YouTube & brand films',
    description:
      'Transform raw clips into cinema-grade viral content featuring razor-sharp pacing, animated captions, sound design, luxury color grading, and motion graphics.',
    track: 'digital',
    category: 'Media & Production',
    category_group: 'digital',
    image_url: '/images/services/video-editing-reels.webp',
    price_standard_ghs: 150,
    price_pro_ghs: 340,
    price_vip_ghs: 680,
    turnaround_standard: '3 Days',
    turnaround_pro: '48 Hours',
    turnaround_vip: '24 Hours Express',
    deliverables_standard: ['1 Edited Short-Form Video (up to 90s)', 'Dynamic Captions & Music Sync', '1080p Vertical Export'],
    deliverables_pro: ['3 Viral Reels OR 1 Long-Form Edit (10m)', 'Motion Graphics & Sound Design', 'Color Grading + Thumbnail'],
    deliverables_vip: ['6 Viral Reels + 1 Cinematic Promo', '4K Master Exports + Raw Project', 'Priority 24h Turnaround'],
    addons: [
      { id: 'express_24h', label: '24-Hour Express Edit', price_ghs: 80, description: 'Jump to the front of the editing queue' },
      { id: 'raw_captions', label: 'Custom Viral Thumbnail Pack (3x)', price_ghs: 70, description: 'High-CTR YouTube/Reel covers' },
    ],
    application_schema: [
      { key: 'editing_software', label: 'Editing Suite', type: 'text', required: true, placeholder: 'e.g. Premiere Pro, DaVinci Resolve, After Effects, CapCut Pro' },
      { key: 'showreel_url', label: 'Showreel / Sample Videos Link', type: 'url', required: true, placeholder: 'https://drive.google.com/... or YouTube' },
      { key: 'specialty_format', label: 'Primary Specialty', type: 'select', required: true, options: ['Short-Form Viral Reels/TikTok', 'YouTube Documentaries', 'Luxury Brand Commercials', 'Weddings & Events'] },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 650,
    pro_monthly_pay_max_usd: 1900,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 4,
  },
  {
    slug: 'copywriting-cv',
    title: 'Executive CV, LinkedIn & Copywriting',
    tagline: 'ATS-winning resumes, persuasive sales pages & LinkedIn makeovers',
    description:
      'Stand out in global hiring pools or triple your landing page conversions with sharp executive CVs, tailored cover letters, LinkedIn optimization, and persuasive email/sales copy.',
    track: 'digital',
    category: 'Writing & Career',
    category_group: 'digital',
    image_url: '/images/services/copywriting-cv.webp',
    price_standard_ghs: 120,
    price_pro_ghs: 260,
    price_vip_ghs: 520,
    turnaround_standard: '3 Days',
    turnaround_pro: '48 Hours',
    turnaround_vip: '24 Hours Express',
    deliverables_standard: ['ATS-Optimized Executive CV (Word + PDF)', 'Keyword Alignment for Target Role', '1 Revision Round'],
    deliverables_pro: ['CV + Custom Cover Letter', 'Full LinkedIn Profile Optimization', 'Interview Prep Cheat-Sheet'],
    deliverables_vip: ['Complete Executive Career Suite OR Sales Page Copy', 'Email Welcome Sequence (5 emails)', '1-on-1 Strategy Call'],
    addons: [
      { id: 'express_24h', label: '24-Hour Rush Delivery', price_ghs: 70, description: 'Delivered next day' },
      { id: 'extra_cover', label: '2nd Tailored Cover Letter', price_ghs: 50, description: 'Targeted for a second industry/role' },
    ],
    application_schema: [
      { key: 'writing_focus', label: 'Primary Writing Focus', type: 'select', required: true, options: ['Executive CVs & LinkedIn', 'Direct-Response Sales Copy', 'Academic / Grant Proposals', 'All of the Above'] },
      { key: 'writing_samples_url', label: 'Portfolio / Sample Docs URL', type: 'url', required: true, placeholder: 'https://...' },
      { key: 'industries_served', label: 'Industries You Know Best', type: 'text', required: true, placeholder: 'e.g. Tech, Finance, Healthcare, NGO, SaaS' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 500,
    pro_monthly_pay_max_usd: 1400,
    pro_pay_cadence: 'monthly',
    is_featured: false,
    sort_order: 5,
  },
  {
    slug: 'virtual-assistant',
    title: 'Dedicated Virtual Assistant & Ops',
    tagline: 'Inbox mastery, scheduling, CRM, research & executive support',
    description:
      'Reclaim 15+ hours weekly with a reliable, English-fluent HorPal-vetted executive assistant handling customer support, calendar management, lead research, spreadsheets, and admin tasks.',
    track: 'digital',
    category: 'Business Support',
    category_group: 'digital',
    image_url: '/images/services/virtual-assistant.webp',
    price_standard_ghs: 200,
    price_pro_ghs: 450,
    price_vip_ghs: 900,
    turnaround_standard: '10 Hours Pack',
    turnaround_pro: '25 Hours Pack',
    turnaround_vip: '60 Hours / Dedicated',
    deliverables_standard: ['10 Dedicated Support Hours', 'Email, Calendar & Data Entry', 'Daily Summary Updates'],
    deliverables_pro: ['25 Hours Executive Ops Support', 'CRM, Research & Customer Care', 'SOP Documentation Included'],
    deliverables_vip: ['60 Hours Priority Ops Specialist', 'Dedicated Time-Zone Alignment', 'Team Coordination & Reporting'],
    addons: [
      { id: 'weekend_coverage', label: 'Weekend Priority Standby', price_ghs: 120, description: 'Saturday & Sunday urgent inbox care' },
      { id: 'lead_list', label: '100 Verified B2B Leads Sheet', price_ghs: 100, description: 'Clean enriched spreadsheet' },
    ],
    application_schema: [
      { key: 'timezone_hours', label: 'Time Zone & Weekly Availability', type: 'text', required: true, placeholder: 'e.g. GMT, 30 hrs/week, Mon–Sat' },
      { key: 'tools_mastered', label: 'Productivity & CRM Tools', type: 'text', required: true, placeholder: 'e.g. Notion, Slack, HubSpot, Excel, Canva, Google Workspace' },
      { key: 'typing_and_comms', label: 'Spoken Languages & Accent Clarity', type: 'text', required: true, placeholder: 'e.g. Fluent English, French' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 550,
    pro_monthly_pay_max_usd: 1300,
    pro_pay_cadence: 'monthly',
    is_featured: false,
    sort_order: 6,
  },
  {
    slug: 'online-tutoring',
    title: '1-on-1 Online Private Tutoring',
    tagline: 'Coding, Math, IELTS, Business, Languages & University prep',
    description:
      'Accelerate mastery with personalized live video sessions from top-scoring mentors in software engineering, SAT/IELTS prep, mathematics, finance, sciences, or foreign languages.',
    track: 'digital',
    category: 'Education & Coaching',
    category_group: 'digital',
    image_url: '/images/services/online-tutoring.webp',
    price_standard_ghs: 140,
    price_pro_ghs: 300,
    price_vip_ghs: 600,
    turnaround_standard: '2 Live Sessions',
    turnaround_pro: '5 Live Sessions',
    turnaround_vip: '12 Live Sessions',
    deliverables_standard: ['2x 60-Min Live 1-on-1 Lessons', 'Custom Study Notes PDF', 'Practice Worksheet'],
    deliverables_pro: ['5x 60-Min Coaching Sessions', 'Personalized Progress Roadmap', 'WhatsApp Q&A Between Lessons'],
    deliverables_vip: ['12x 60-Min Mastery Package', 'Mock Exams & Graded Feedback', 'Recorded Session Recaps'],
    addons: [
      { id: 'exam_pack', label: 'Custom Mock Exam & Grading', price_ghs: 80, description: 'Full timed exam review' },
    ],
    application_schema: [
      { key: 'subjects_taught', label: 'Subjects & Topics You Teach', type: 'text', required: true, placeholder: 'e.g. Python, Calculus, IELTS, Accounting, French' },
      { key: 'student_levels', label: 'Levels Taught', type: 'select', required: true, options: ['Primary / High School', 'University / College', 'Professionals / Adults', 'All Levels'] },
      { key: 'credentials_summary', label: 'Degrees / Teaching Credentials', type: 'textarea', required: true, placeholder: 'List certifications, test scores, or years teaching' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 500,
    pro_monthly_pay_max_usd: 1500,
    pro_pay_cadence: 'monthly',
    is_featured: false,
    sort_order: 8,
  },
  {
    slug: 'ai-automation',
    title: 'AI Workflows & Business Automation',
    tagline: 'Custom AI agents, WhatsApp bots, CRM pipelines & Make/Zapier ops',
    description:
      'Automate repetitive sales, customer support, invoicing, and content operations using smart AI agents, webhook workflows, and custom integrations built by vetted automation architects.',
    track: 'digital',
    category: 'Tech & Engineering',
    category_group: 'digital',
    image_url: '/images/services/ai-automation.webp',
    price_standard_ghs: 350,
    price_pro_ghs: 750,
    price_vip_ghs: 1500,
    turnaround_standard: '3–5 Days',
    turnaround_pro: '5–7 Days',
    turnaround_vip: '7–10 Days',
    deliverables_standard: ['1 End-to-End Automated Workflow', 'Testing & Handover Video', 'Error Alert Setup'],
    deliverables_pro: ['3 Integrated AI Workflows / Chatbot', 'CRM, Email or WhatsApp Sync', '30-Day Tuning Support'],
    deliverables_vip: ['Full Company AI Operating System', 'Custom Knowledge-Base Agent', 'Staff Training + Priority Maintenance'],
    addons: [
      { id: 'maintenance_30d', label: 'Extra 30-Day Monitoring Care', price_ghs: 180, description: 'Proactive bug fixes & prompt tuning' },
    ],
    application_schema: [
      { key: 'automation_stack', label: 'Automation Tools & AI Platforms', type: 'text', required: true, placeholder: 'e.g. n8n, Make, Zapier, OpenAI API, LangChain, WhatsApp Cloud' },
      { key: 'past_automation_url', label: 'Case Study / Demo Link', type: 'url', required: true, placeholder: 'https://loom.com/... or website' },
      { key: 'api_coding_level', label: 'Custom Code / API Comfort', type: 'select', required: true, options: ['Strong (Python / TypeScript)', 'Intermediate (Webhooks / JS)', 'No-code platforms only'] },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 1100,
    pro_monthly_pay_max_usd: 3000,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 7,
  },

  // ===================== 8 IN-PERSON / LOCAL SERVICES (50/50 WORLD) =====================
  {
    slug: 'home-office-cleaning',
    title: 'Executive Home & Office Deep Cleaning',
    tagline: 'Hotel-grade deep sanitization for apartments, villas & offices',
    description:
      'Arrive home or open your office to spotless perfection. Our ID-verified cleaning specialists handle kitchens, bathrooms, floors, glass, upholstery, and move-in/post-event resets.',
    track: 'in_person',
    category: 'Home & Lifestyle',
    category_group: 'home_care',
    image_url: '/images/services/home-office-cleaning.webp',
    price_standard_ghs: 220,
    price_pro_ghs: 420,
    price_vip_ghs: 780,
    turnaround_standard: '3–4 Hours',
    turnaround_pro: '5–6 Hours',
    turnaround_vip: 'Full-Day Team',
    deliverables_standard: ['1–2 Bedroom Apartment or Small Office', 'Kitchen, Baths & Floors Sanitized', 'Surface Dusting & Trash Removal'],
    deliverables_pro: ['3–4 Bedroom Home or Medium Office', 'Inside Fridge, Oven & Windows', 'Balcony & Deep Stain Focus'],
    deliverables_vip: ['5+ Bed Villa / Executive Floor / Post-Construction', '2–4 Specialist Crew + Steam Clean', 'Quality Checklist Sign-Off'],
    addons: [
      { id: 'eco_supplies', label: 'Bring Premium Supplies & Machines', price_ghs: 90, description: 'Full eco-safe detergents & vacuum kit' },
      { id: 'weekend_slot', label: 'Weekend / Same-Day Slot', price_ghs: 70, description: 'Priority urgent dispatch' },
    ],
    application_schema: [
      { key: 'equipment_owned', label: 'Equipment & Supplies You Bring', type: 'text', required: true, placeholder: 'e.g. Vacuum, steam mop, microfiber kit, eco cleaners' },
      { key: 'team_size', label: 'Solo or Crew?', type: 'select', required: true, options: ['Solo Specialist', '2-Person Team', '3+ Person Crew'] },
      { key: 'service_types', label: 'Cleaning Types Offered', type: 'text', required: true, placeholder: 'e.g. Deep clean, Airbnb turnover, Office, Post-construction' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 350,
    pro_monthly_pay_max_usd: 900,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 11,
  },
  {
    slug: 'event-photography',
    title: 'Event Photography & Videography',
    tagline: 'Weddings, corporate galas, birthdays, portraits & highlight films',
    description:
      'Capture timeless luxury imagery with vetted photographers and cinematographers delivering crisp full-frame photos, color-graded highlights, and fast cloud gallery delivery.',
    track: 'in_person',
    category: 'Events & Media',
    category_group: 'events_lifestyle',
    image_url: '/images/services/event-photography.webp',
    price_standard_ghs: 450,
    price_pro_ghs: 900,
    price_vip_ghs: 1800,
    turnaround_standard: '3 Hours Coverage',
    turnaround_pro: '6 Hours Coverage',
    turnaround_vip: 'Full-Day + Drone',
    deliverables_standard: ['1 Lead Photographer (3 Hrs)', '80+ Edited High-Res Photos', 'Online Private Gallery (5 Days)'],
    deliverables_pro: ['Photographer + Videographer (6 Hrs)', '200+ Edited Photos + 3-Min Highlight Film', '48h Sneak-Peek Set (15 Photos)'],
    deliverables_vip: ['Dual-Shooter Crew + Drone Aerials (Full Day)', '400+ Photos + Full Film + Reels', 'Express 72h Gallery Delivery'],
    addons: [
      { id: 'drone_pack', label: '4K Drone Aerial Add-On', price_ghs: 280, description: 'Licensed sweeping venue & crowd shots' },
      { id: 'same_day_edit', label: 'Same-Night 10-Photo Press Kit', price_ghs: 150, description: 'Instant social posting before midnight' },
    ],
    application_schema: [
      { key: 'camera_drone_gear', label: 'Camera Bodies, Lenses & Drone Gear', type: 'text', required: true, placeholder: 'e.g. Sony A7IV, 24-70mm f/2.8, DJI Mini 4 Pro, Godox Lighting' },
      { key: 'gallery_portfolio_url', label: 'Online Gallery / Instagram Portfolio', type: 'url', required: true, placeholder: 'https://instagram.com/...' },
      { key: 'offers_video', label: 'Do you shoot both photo & video?', type: 'select', required: true, options: ['Both Photo & Video', 'Photography Only', 'Videography Only'] },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 700,
    pro_monthly_pay_max_usd: 2200,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 17,
  },
  {
    slug: 'makeup-hair-grooming',
    title: 'On-Demand Beauty, Makeup & Grooming',
    tagline: 'Bridal glam, editorial makeup, braiding, wigs & executive barbering',
    description:
      'Get camera-ready from the comfort of your home, hotel, or venue with certified makeup artists, luxury hairstylists, and precision mobile barbers.',
    track: 'in_person',
    category: 'Beauty & Wellness',
    category_group: 'events_lifestyle',
    image_url: '/images/services/makeup-hair-grooming.webp',
    price_standard_ghs: 180,
    price_pro_ghs: 360,
    price_vip_ghs: 700,
    turnaround_standard: 'Single Glam Session',
    turnaround_pro: 'Full Glam + Hair/Fade',
    turnaround_vip: 'Bridal / Group VIP',
    deliverables_standard: ['1 Full Soft-Glam Makeup OR Precision Barber Session', 'Sanitized Pro Kit', 'Setting Spray Finish'],
    deliverables_pro: ['Full Luxury Glam Makeup + Hair Styling / Wig Install', 'Lashes Included', 'On-Location Travel Included'],
    deliverables_vip: ['Bridal / Red-Carpet VIP Package + Touch-Up Kit', 'Skin Prep & Trial Consultation', 'On-Site Standby (3 Hrs)'],
    addons: [
      { id: 'extra_person', label: 'Additional Guest Glam / Cut', price_ghs: 140, description: 'Add a friend or family member' },
      { id: 'early_morning', label: 'Before 7AM Early-Call Slot', price_ghs: 80, description: 'For weddings & flights' },
    ],
    application_schema: [
      { key: 'beauty_specialty', label: 'Primary Craft', type: 'select', required: true, options: ['Makeup Artist (MUA)', 'Hair Stylist / Wig Install', 'Luxury Mobile Barber', 'Full Glam (Makeup + Hair)'] },
      { key: 'kit_brands', label: 'Key Kit Brands & Hygiene Standard', type: 'text', required: true, placeholder: 'e.g. MAC, NARS, Fenty, Hospital-grade sanitizers' },
      { key: 'lookbook_url', label: 'Instagram / Lookbook URL', type: 'url', required: true, placeholder: 'https://instagram.com/...' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 450,
    pro_monthly_pay_max_usd: 1300,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 18,
  },
  {
    slug: 'private-chef-catering',
    title: 'Private Chef & Luxury Catering',
    tagline: 'Romantic dinners, family feasts, corporate dining & Continental/African menus',
    description:
      'Turn any evening or celebration into a five-star culinary experience with vetted private chefs crafting customized menus, table plating, and spotless kitchen cleanup.',
    track: 'in_person',
    category: 'Culinary & Events',
    category_group: 'home_care',
    image_url: '/images/services/private-chef-catering.webp',
    price_standard_ghs: 500,
    price_pro_ghs: 1100,
    price_vip_ghs: 2200,
    turnaround_standard: 'Up to 4 Guests',
    turnaround_pro: 'Up to 12 Guests',
    turnaround_vip: 'Up to 35 Guests',
    deliverables_standard: ['3-Course Custom Menu (2–4 Guests)', 'Chef Prep & Luxury Plating', 'Full Kitchen Cleanup'],
    deliverables_pro: ['Full Dinner Party / Buffet (up to 12 Guests)', 'Menu Planning & Shopping List', 'Serving Setup & Cleanup'],
    deliverables_vip: ['Luxury Event Catering (up to 35 Guests)', 'Chef + Waitstaff Service', 'Custom Canapés, Mains & Desserts'],
    addons: [
      { id: 'grocery_errand', label: 'Chef Handles Grocery Sourcing', price_ghs: 150, description: 'Ingredients billed transparently via receipt' },
      { id: 'mixologist', label: 'Private Cocktail / Mocktail Mixologist', price_ghs: 320, description: 'Signature event drinks bar' },
    ],
    application_schema: [
      { key: 'cuisine_specialties', label: 'Culinary Specialties', type: 'text', required: true, placeholder: 'e.g. West African Fine Dining, Continental, Vegan, Sushi, Pastry' },
      { key: 'max_guests', label: 'Max Event Capacity (Guests)', type: 'number', required: true, placeholder: 'e.g. 50' },
      { key: 'food_safety_cert', label: 'Culinary Training / Food Safety Cert', type: 'text', placeholder: 'e.g. Culinary school, Hygiene cert' },
      { key: 'menu_portfolio_url', label: 'Food Photos / IG Link', type: 'url', placeholder: 'https://instagram.com/...' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 650,
    pro_monthly_pay_max_usd: 1800,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 12,
  },
  {
    slug: 'home-repairs-tech',
    title: 'Certified Electrical, Plumbing & AC Pro',
    tagline: 'Fast, safe diagnostics, wiring, leak repairs & AC servicing',
    description:
      'Skip unreliable handymen. Book background-checked electricians, plumbers, and HVAC technicians for installations, fault-finding, CCTV/smart-home setup, and emergency repairs.',
    track: 'in_person',
    category: 'Home & Technical',
    category_group: 'trades',
    image_url: '/images/services/home-repairs-tech.webp',
    price_standard_ghs: 200,
    price_pro_ghs: 400,
    price_vip_ghs: 750,
    turnaround_standard: 'Single Inspection / Fix',
    turnaround_pro: 'Multi-Point Service',
    turnaround_vip: 'Full Home / Emergency',
    deliverables_standard: ['Diagnostic Visit + Minor Repair', 'Safety Check Report', '30-Day Workmanship Warranty'],
    deliverables_pro: ['AC Servicing OR Full Fixture/Leak Repair (up to 3 hrs)', 'Neat Cable & Site Cleanup', '60-Day Warranty'],
    deliverables_vip: ['Priority Same-Day Emergency Dispatch', 'Solar / Inverter / Full-Home Inspection', '90-Day Warranty'],
    addons: [
      { id: 'emergency_2h', label: '2-Hour Urgent Dispatch', price_ghs: 120, description: 'Immediate priority routing' },
    ],
    application_schema: [
      { key: 'trade_license', label: 'Primary Trade & Certifications', type: 'text', required: true, placeholder: 'e.g. Certified Electrician, Licensed Plumber, HVAC Engineer' },
      { key: 'tools_carried', label: 'Diagnostic Tools Owned', type: 'text', required: true, placeholder: 'e.g. Multimeter, AC gauges, pipe cutter, safety gear' },
      { key: 'emergency_ready', label: 'Available for urgent calls?', type: 'select', required: true, options: ['Yes — 24/7 urgent calls', 'Daytime only (7am–7pm)'] },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 550,
    pro_monthly_pay_max_usd: 1500,
    pro_pay_cadence: 'monthly',
    is_featured: false,
    sort_order: 14,
  },
  {
    slug: 'personal-fitness',
    title: 'In-Person Fitness & Body Coach',
    tagline: 'Weight loss, strength, boxing & tailored mobility training at home or gym',
    description:
      'Transform your physique and energy with certified coaches delivering 1-on-1 strength, HIIT, fat-loss, or posture sessions at your home, estate gym, or preferred studio.',
    track: 'in_person',
    category: 'Beauty & Wellness',
    category_group: 'events_lifestyle',
    image_url: '/images/services/personal-fitness.webp',
    price_standard_ghs: 180,
    price_pro_ghs: 380,
    price_vip_ghs: 720,
    turnaround_standard: '2 Training Sessions',
    turnaround_pro: '5 Training Sessions',
    turnaround_vip: '12-Session Transformation',
    deliverables_standard: ['2x 60-Min Private Sessions', 'Body Baseline Assessment', 'Form & Recovery Guide'],
    deliverables_pro: ['5x 60-Min Coached Sessions', 'Custom Nutrition Macro Plan', 'Weekly Check-In Tracking'],
    deliverables_vip: ['12x Full Body Transformation Pack', 'Meal Plan + Home/Gym Splits', 'Daily WhatsApp Accountability'],
    addons: [
      { id: 'partner_join', label: 'Couples / Partner Training (+1)', price_ghs: 100, description: 'Train together for less' },
    ],
    application_schema: [
      { key: 'coaching_specialty', label: 'Training Specialty', type: 'select', required: true, options: ['Weight Loss & HIIT', 'Strength & Hypertrophy', 'Boxing / Conditioning', 'Yoga / Mobility & Rehab'] },
      { key: 'certifications', label: 'Fitness Certifications / CPR', type: 'text', required: true, placeholder: 'e.g. NASM, ACE, ISSA, Sports Science' },
      { key: 'portable_gear', label: 'Equipment You Can Bring', type: 'text', placeholder: 'e.g. Kettlebells, bands, mats, boxing pads' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 550,
    pro_monthly_pay_max_usd: 1600,
    pro_pay_cadence: 'monthly',
    is_featured: false,
    sort_order: 20,
  },
  {
    slug: 'vip-chauffeur',
    title: 'Airport Pickup & Executive Chauffeur',
    tagline: 'Punctual luxury sedans/SUVs, airport meet-and-greet & business transfers',
    description:
      'Travel safely and arrive in unmistakable comfort with vetted executive chauffeurs offering real-time flight tracking, air-conditioned premium vehicles, and hourly VIP standby.',
    track: 'in_person',
    category: 'Transport & VIP',
    category_group: 'events_lifestyle',
    image_url: '/images/services/vip-chauffeur.webp',
    price_standard_ghs: 300,
    price_pro_ghs: 650,
    price_vip_ghs: 1300,
    turnaround_standard: 'One-Way Airport Transfer',
    turnaround_pro: 'Half-Day (6 Hrs) Standby',
    turnaround_vip: 'Full-Day VIP SUV (12 Hrs)',
    deliverables_standard: ['Airport Pickup or Drop-Off (Executive Sedan)', 'Flight Delay Monitoring & Name Sign', 'Complimentary Water & Wi-Fi'],
    deliverables_pro: ['6-Hour City Executive Chauffeur', 'Multiple Business/Event Stops', 'Fuel Included (Within Metro)'],
    deliverables_vip: ['12-Hour Luxury SUV / Executive Class', 'VIP Meet & Greet Protocol', 'Professional Suit-Attired Driver'],
    addons: [
      { id: 'round_trip', label: 'Add Return Transfer', price_ghs: 260, description: 'Scheduled pickup & drop-off bundle' },
      { id: 'flower_welcome', label: 'VIP Welcome Bouquet', price_ghs: 180, description: 'Ideal for guests, spouses & VIPs' },
    ],
    application_schema: [
      { key: 'vehicle_model_year', label: 'Vehicle Make, Model & Year', type: 'text', required: true, placeholder: 'e.g. 2022 Toyota Land Cruiser Prado / Mercedes E-Class' },
      { key: 'license_and_insurance', label: 'Valid Commercial License & Comprehensive Insurance?', type: 'select', required: true, options: ['Yes — Both Active & Verified', 'Private License Only'] },
      { key: 'vehicle_photos_url', label: 'Vehicle Interior/Exterior Photos URL', type: 'url', placeholder: 'https://drive.google.com/...' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 500,
    pro_monthly_pay_max_usd: 1400,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 21,
  },
  {
    slug: 'event-decor-planning',
    title: 'Luxury Event Styling & Planning',
    tagline: 'Floral installations, lighting design, weddings, proposals & corporate galas',
    description:
      'Turn venues into breathtaking dark-gold or floral wonderlands with vetted planners overseeing moodboards, vendor coordination, lighting, table styling, and smooth day-of execution.',
    track: 'in_person',
    category: 'Events & Media',
    category_group: 'events_lifestyle',
    image_url: '/images/services/event-decor-planning.webp',
    price_standard_ghs: 600,
    price_pro_ghs: 1250,
    price_vip_ghs: 2400,
    turnaround_standard: 'Intimate Setup (≤25)',
    turnaround_pro: 'Mid-Size Event (≤80)',
    turnaround_vip: 'Grand Luxury Gala',
    deliverables_standard: ['Styling Moodboard & Intimate Decor', 'Backdrop, Balloons/Florals & Lighting', 'Setup & Takedown'],
    deliverables_pro: ['Full Venue Styling (up to 80 Guests)', 'Vendor Timeline & Coordination', 'Tablescapes, Chargers & Signage'],
    deliverables_vip: ['Complete Luxury Event Planning & Production', 'Full On-Site Coordinator Crew', 'Premium Floral & Ambient Lighting Direction'],
    addons: [
      { id: 'proposal_letters', label: 'LED Marquee Letters / Neon Sign', price_ghs: 250, description: 'Custom illuminated focal piece' },
    ],
    application_schema: [
      { key: 'event_types', label: 'Event Types Styled', type: 'text', required: true, placeholder: 'e.g. Weddings, Proposals, Corporate Galas, Birthdays' },
      { key: 'max_event_budget', label: 'Largest Event Managed (Guests)', type: 'number', required: true, placeholder: 'e.g. 300' },
      { key: 'decor_portfolio_url', label: 'Portfolio / IG Showcase Link', type: 'url', required: true, placeholder: 'https://instagram.com/...' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 750,
    pro_monthly_pay_max_usd: 2400,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 19,
  },
  // ===================== 5 NEW FLAGSHIP SERVICES (TOTAL = 21) =====================
  {
    slug: 'nanny-childcare',
    title: 'Nanny & Childcare Specialist',
    tagline: 'Vetted, warm, background-checked nannies for newborns, toddlers & school-age kids',
    description:
      'Hire trusted, identity-verified nannies matched precisely to your family preferences—age range, gender, live-in or daily live-out schedule, languages, CPR awareness, school runs, and meal prep—protected by HorPal Escrow and Free Re-Match.',
    track: 'in_person',
    category: 'Home & Family Care',
    category_group: 'home_care',
    image_url: '/images/services/nanny-childcare.webp',
    price_standard_ghs: 350,
    price_pro_ghs: 650,
    price_vip_ghs: 1400,
    turnaround_standard: 'One-Time / Weekend Care',
    turnaround_pro: 'Daily Live-Out Placement',
    turnaround_vip: 'Live-In Executive Nanny',
    deliverables_standard: ['Vetted Childcare Visit (Up to 8 Hrs)', 'Age-Appropriate Play & Supervision', 'Escrow & 4-Digit Arrival PIN'],
    deliverables_pro: ['Matched Daily Live-Out Nanny Placement', 'ID, Address & Reference Screening', 'School Runs, Meals & Routine Support'],
    deliverables_vip: ['Dedicated Live-In Executive Nanny Match', 'Newborn / Infant Specialist Option', 'Priority Free Replacement Guarantee'],
    addons: [
      { id: 'cpr_verified', label: 'First-Aid / CPR Aware Match', price_ghs: 90, description: 'Prioritize nannies with childcare first-aid training' },
      { id: 'weekend_overnight', label: 'Weekend / Evening Standby', price_ghs: 140, description: 'Extended care coverage for late shifts or travel' },
    ],
    application_schema: [
      { key: 'child_age_groups', label: 'Age Groups You Care For', type: 'select', required: true, options: ['Newborn & Infants (0–12m)', 'Toddlers (1–3 yrs)', 'School Age (4–12 yrs)', 'All Ages'] },
      { key: 'arrangement', label: 'Preferred Arrangement', type: 'select', required: true, options: ['Live-In', 'Daily Live-Out', 'Part-Time / Weekends', 'All Arrangements'] },
      { key: 'cpr_first_aid', label: 'First-Aid / CPR Training?', type: 'select', required: true, options: ['Yes — Certified', 'Basic Awareness', 'No'] },
      { key: 'languages_spoken', label: 'Languages Spoken', type: 'text', required: true, placeholder: 'e.g. English, Twi, French' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 350,
    pro_monthly_pay_max_usd: 950,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 9,
  },
  {
    slug: 'house-help-domestic',
    title: 'Trusted House Help & Domestic Manager',
    tagline: 'Reliable live-in or daily house helpers for cleaning, laundry, cooking & home care',
    description:
      'Get matched with thoroughly vetted domestic helpers and household managers tailored to your schedule, cooking style, laundry needs, pet-friendliness, and language preferences—with 100% escrow protection and 4-digit Safe-Handshake PINs.',
    track: 'in_person',
    category: 'Home & Family Care',
    category_group: 'home_care',
    image_url: '/images/services/house-help-domestic.webp',
    price_standard_ghs: 280,
    price_pro_ghs: 550,
    price_vip_ghs: 1200,
    turnaround_standard: 'Single-Day Reset',
    turnaround_pro: 'Daily Live-Out Placement',
    turnaround_vip: 'Live-In Household Manager',
    deliverables_standard: ['Full-Day Domestic Help Visit', 'Cleaning, Tidying & Dishwashing', 'ID-Verified Arrival with Safe PIN'],
    deliverables_pro: ['Matched Daily Live-Out House Help', 'Laundry, Ironing & Meal Prep Option', 'Background & Reference Screening'],
    deliverables_vip: ['Dedicated Live-In Domestic Manager', 'Full Household Upkeep & Errands', 'Priority Replacement Warranty Ready'],
    addons: [
      { id: 'cooking_included', label: 'Add Home Cooking Specialty', price_ghs: 95, description: 'Match with helpers experienced in local & continental meals' },
      { id: 'pet_friendly_match', label: 'Pet-Friendly Home Match', price_ghs: 60, description: 'Comfort & care around dogs or cats' },
    ],
    application_schema: [
      { key: 'duties_offered', label: 'Domestic Duties Offered', type: 'text', required: true, placeholder: 'e.g. Deep cleaning, laundry, ironing, family cooking, groceries' },
      { key: 'arrangement', label: 'Preferred Arrangement', type: 'select', required: true, options: ['Live-In', 'Daily Live-Out', 'Part-Time / Weekends', 'Flexible'] },
      { key: 'cooking_skills', label: 'Cooking Capability', type: 'select', required: true, options: ['Local & Continental Dishes', 'Local Dishes Only', 'Light Meals / Prep Only', 'No Cooking'] },
      { key: 'references_ready', label: 'Verifiable Past Employer Reference?', type: 'select', required: true, options: ['Yes — 2+ References', 'Yes — 1 Reference', 'In Progress'] },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 300,
    pro_monthly_pay_max_usd: 750,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 10,
  },
  {
    slug: 'elderly-home-care',
    title: 'Elderly & Companion Home Care',
    tagline: 'Compassionate, dignified in-home care, companionship & daily living support for seniors',
    description:
      'Ensure peace of mind for aging parents or loved ones with vetted, patient home care companions offering mobility support, medication reminders, nutritious meal prep, gentle housekeeping, and overnight watch—ideal for local families and diaspora bookings.',
    track: 'in_person',
    category: 'Home & Family Care',
    category_group: 'home_care',
    image_url: '/images/services/elderly-home-care.webp',
    price_standard_ghs: 380,
    price_pro_ghs: 750,
    price_vip_ghs: 1600,
    turnaround_standard: 'Single Companion Shift',
    turnaround_pro: 'Daily Live-Out Caregiver',
    turnaround_vip: 'Live-In / Overnight Care',
    deliverables_standard: ['Vetted Companion Visit (Up to 8 Hrs)', 'Companionship, Meals & Mobility Support', 'Family Update Summary via WhatsApp'],
    deliverables_pro: ['Matched Daily Live-Out Caregiver', 'Medication Reminders & Vital Checks', 'Light Housekeeping & Errands'],
    deliverables_vip: ['Dedicated Live-In Senior Care Companion', 'Overnight Watch & Priority Support', 'Free Re-Match & Replacement Protection'],
    addons: [
      { id: 'family_updates', label: 'Daily Diaspora Family Photo/Text Report', price_ghs: 70, description: 'Scheduled peace-of-mind check-ins for family abroad' },
      { id: 'mobility_specialist', label: 'Mobility / Post-Surgery Support Tier', price_ghs: 150, description: 'Match with caregivers experienced in physical assistance' },
    ],
    application_schema: [
      { key: 'care_experience', label: 'Senior Care Experience', type: 'select', required: true, options: ['Licensed Nurse / HCA', 'Trained Caregiver (3+ yrs)', 'Companion & Home Care (2+ yrs)'] },
      { key: 'overnight_ready', label: 'Available for Overnight / Live-In Shifts?', type: 'select', required: true, options: ['Yes — Live-In', 'Yes — Overnight Shifts', 'Daytime Only'] },
      { key: 'skills_certs', label: 'Certifications & Key Skills', type: 'text', required: true, placeholder: 'e.g. BP/sugar monitoring, dementia care, CPR, mobility support' },
    ],
    supports_recurring: true,
    pro_monthly_pay_min_usd: 400,
    pro_monthly_pay_max_usd: 1100,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 13,
  },
  {
    slug: 'handyman-home-repairs',
    title: 'Handyman, Carpentry & Home Repairs',
    tagline: 'Precision carpentry, door locks, shelving, TV mounting, furniture assembly & fixes',
    description:
      'Book reliable multi-skill technicians and master carpenters for cabinetry, door and lock repairs, curtain rods, TV wall mounting, flat-pack assembly, silicone sealing, and everyday property upkeep—clean finish guaranteed.',
    track: 'in_person',
    category: 'Repairs, Trades & Property',
    category_group: 'trades',
    image_url: '/images/services/handyman-home-repairs.webp',
    price_standard_ghs: 180,
    price_pro_ghs: 360,
    price_vip_ghs: 720,
    turnaround_standard: 'Quick Fix (1–2 Tasks)',
    turnaround_pro: 'Half-Day Handyman (4 Hrs)',
    turnaround_vip: 'Full-Day Carpentry & Punch List',
    deliverables_standard: ['Single Task Repair or Mounting', 'Clean Work Area & Tool Kit', '30-Day Workmanship Assurance'],
    deliverables_pro: ['Up to 4 Hours Multi-Task Repairs', 'Doors, Hinges, Locks & Shelving', '60-Day Workmanship Assurance'],
    deliverables_vip: ['Full-Day Master Carpenter / Crew', 'Bespoke Woodwork, Cabinets & Property Punch List', 'Priority Same-Day Option'],
    addons: [
      { id: 'same_day_dispatch', label: 'Same-Day Urgent Dispatch', price_ghs: 100, description: 'Priority technician arrival today' },
      { id: 'materials_pickup', label: 'Hardware & Materials Errand', price_ghs: 80, description: 'Technician picks up screws, brackets, or hinges (receipt billed transparently)' },
    ],
    application_schema: [
      { key: 'core_skills', label: 'Primary Handyman / Carpentry Skills', type: 'text', required: true, placeholder: 'e.g. Carpentry, TV mounting, locks, doors, furniture assembly, tiling' },
      { key: 'tools_owned', label: 'Power Tools Carried', type: 'text', required: true, placeholder: 'e.g. Cordless drill, laser level, saw, stud finder, full hand kit' },
      { key: 'years_trade', label: 'Years in Trade', type: 'number', required: true, placeholder: 'e.g. 5' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 450,
    pro_monthly_pay_max_usd: 1200,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 15,
  },
  {
    slug: 'interior-painting',
    title: 'Interior Painting & Property Refresh',
    tagline: 'Razor-sharp walls, ceilings, accent finishes, plaster patching & spotless cleanup',
    description:
      'Refresh apartments, villas, offices, and rental turnovers with vetted professional painters delivering flawless surface preparation, crack filling, low-odor satin or matte finishes, full floor masking, and spotless cleanup.',
    track: 'in_person',
    category: 'Repairs, Trades & Property',
    category_group: 'trades',
    image_url: '/images/services/interior-painting.webp',
    price_standard_ghs: 450,
    price_pro_ghs: 950,
    price_vip_ghs: 1900,
    turnaround_standard: 'Single Room / Accent Wall',
    turnaround_pro: '2–3 Bedroom Apartment',
    turnaround_vip: 'Full Villa / Commercial Refresh',
    deliverables_standard: ['1 Room or Feature Accent Wall', 'Surface Prep, Tape Masking & 2 Coats', 'Drop-Cloth Protection & Cleanup'],
    deliverables_pro: ['2–3 Bedroom Living Space Repaint', 'Minor Crack Filling & Priming', 'Crisp Trim, Ceilings & Full Cleanup'],
    deliverables_vip: ['Full Villa, Penthouse or Office Floor', 'Dedicated Multi-Painter Crew', 'Color Consultation & Priority Schedule'],
    addons: [
      { id: 'color_consult', label: 'Designer Color Palette Consultation', price_ghs: 110, description: 'Curated satin/matte finish recommendations before painting' },
      { id: 'minor_plaster', label: 'Deep Wall Skimming & Damp Treatment', price_ghs: 220, description: 'Prep rough walls before final coats' },
    ],
    application_schema: [
      { key: 'painting_specialties', label: 'Painting & Finishing Specialties', type: 'text', required: true, placeholder: 'e.g. Satin/matte interiors, textured walls, exteriors, skimming, wallpaper' },
      { key: 'crew_size', label: 'Solo or Painting Crew?', type: 'select', required: true, options: ['Solo Painter', '2–3 Person Crew', '4+ Person Crew'] },
      { key: 'portfolio_url', label: 'Before/After Photos Link', type: 'url', placeholder: 'https://instagram.com/...' },
    ],
    supports_recurring: false,
    pro_monthly_pay_min_usd: 500,
    pro_monthly_pay_max_usd: 1400,
    pro_pay_cadence: 'monthly',
    is_featured: true,
    sort_order: 16,
  },
];

export const SEED_BUNDLES = [
  {
    slug: 'startup-launch-suite',
    title: 'Startup Launch Suite',
    subtitle: 'Website & App + Luxury Brand Identity + Viral Ads Growth (Save 15%)',
    image_url: '/images/services/web-app-dev.webp',
    included_service_slugs: ['web-app-dev', 'brand-logo-design', 'social-media-ads'],
    discount_percent: 15,
    bundle_price_ghs: Math.round((450 + 180 + 250) * 0.85), // 748 GHS
    is_active: true,
  },
  {
    slug: 'royal-event-suite',
    title: 'Royal Event Suite',
    subtitle: 'Luxury Event Styling + Photo & Video + Private Chef Catering (Save 15%)',
    image_url: '/images/services/event-decor-planning.webp',
    included_service_slugs: ['event-decor-planning', 'event-photography', 'private-chef-catering'],
    discount_percent: 15,
    bundle_price_ghs: Math.round((600 + 450 + 500) * 0.85), // 1318 GHS
    is_active: true,
  },
  {
    slug: 'vip-arrival-glow-suite',
    title: 'VIP Arrival & Glow Suite',
    subtitle: 'Executive Chauffeur + Makeup & Grooming + Deep Home Cleaning (Save 15%)',
    image_url: '/images/services/vip-chauffeur.webp',
    included_service_slugs: ['vip-chauffeur', 'makeup-hair-grooming', 'home-office-cleaning'],
    discount_percent: 15,
    bundle_price_ghs: Math.round((300 + 180 + 220) * 0.85), // 595 GHS
    is_active: true,
  },
];

export const SEED_PROMO_CODES = [
  { code: 'HORPAL10', discount_percent: 10, max_uses: 1000, current_uses: 0, is_active: true },
  { code: 'VIP15', discount_percent: 15, max_uses: 250, current_uses: 0, is_active: true },
];

// Curated ~98 Live In-Person countries (Ghana #1 + key global markets). Remaining ~97 = Expanding Soon.
const LIVE_IN_PERSON_CODES = new Set([
  'GH', 'NG', 'GB', 'US', 'CA', 'ZA', 'KE', 'DE', 'FR', 'ES', 'IT', 'AE', 'AU', 'SG', 'JP', 'PH', 'IN', 'BR', 'JM',
  'NL', 'BE', 'PT', 'IE', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'GR', 'TR', 'IL', 'QA', 'SA', 'KW', 'BH', 'OM',
  'EG', 'MA', 'TN', 'RW', 'TZ', 'UG', 'SN', 'CI', 'CM', 'BW', 'NA', 'MU', 'SC', 'ET', 'ZM', 'ZW',
  'KR', 'MY', 'TH', 'ID', 'VN', 'NZ', 'HK', 'TW', 'CN', 'PK', 'BD', 'LK', 'NP',
  'MX', 'CO', 'AR', 'CL', 'PE', 'CR', 'PA', 'DO', 'TT', 'BB', 'BS', 'LC', 'AG', 'GD',
  'RO', 'HU', 'HR', 'SK', 'SI', 'EE', 'LV', 'LT', 'BG', 'CY', 'MT', 'LU', 'IS',
  'JO', 'LB', 'AZ', 'GE', 'KZ', 'UY', 'EC', 'PY',
]);

const CONTINENT_NAMES: Record<string, string> = {
  AF: 'Africa',
  AN: 'Antarctica',
  AS: 'Asia',
  EU: 'Europe',
  NA: 'North America',
  OC: 'Oceania',
  SA: 'South America',
};

function isoToFlag(code: string): string {
  const cc = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '🌍';
  return String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0)));
}

export function buildWorldCountriesList() {
  const entries = Object.entries(countries as unknown as Record<string, { name: string; emoji?: string; continent: string }>)
    .filter(([code]) => /^[A-Z]{2}$/.test(code) && code !== 'AQ')
    .map(([code, meta]) => ({
      country_code: code,
      country_name: meta.name,
      flag_emoji: meta.emoji || isoToFlag(code),
      continent: CONTINENT_NAMES[meta.continent] || 'Global',
      digital_available: true,
      in_person_available: LIVE_IN_PERSON_CODES.has(code),
    }));

  // Keep Ghana strictly #1, then live markets alphabetically, then expanding markets
  entries.sort((a, b) => {
    if (a.country_code === 'GH') return -1;
    if (b.country_code === 'GH') return 1;
    if (a.in_person_available !== b.in_person_available) return a.in_person_available ? -1 : 1;
    return a.country_name.localeCompare(b.country_name);
  });

  // Cap near 195–200 UN/major countries if countries-list has territories beyond 195 — actually keep all clean ISO entries (~249) or trim minor uninhabited territories?
  // Let's keep a clean list of ~195 sovereign/major countries by keeping all LIVE_IN_PERSON_CODES + balancing expanding soon ~1:1
  const live = entries.filter((e) => e.in_person_available);
  const expanding = entries.filter((e) => !e.in_person_available);

  // If expanding is much larger than live, promote none — keep exact ~50/50 split cleanly capped to ~196 total
  const targetExpanding = Math.min(expanding.length, live.length);
  return [...live, ...expanding.slice(0, targetExpanding)];
}

export async function runPillar4Seed(admin: SupabaseClient) {
  // 1. Services (21 flagship services across 4 categories)
  const serviceRows = SEED_SERVICES.map((s) => ({
    ...s,
    is_active: true,
  }));
  const { error: svcErr } = await admin
    .from('service_catalog')
    .upsert(serviceRows, { onConflict: 'slug' });
  if (svcErr) {
    throw new Error(
      `service_catalog seed failed (${svcErr.code || 'ERR'}): ${svcErr.message}. Run 20261225_pillar4_and_creator_bounty_master.sql and NOTIFY pgrst, 'reload schema';`
    );
  }

  // 2. Bundles (3 power suites)
  const { error: bundleErr } = await admin
    .from('service_bundles')
    .upsert(SEED_BUNDLES, { onConflict: 'slug' });
  if (bundleErr) {
    throw new Error(
      `service_bundles seed failed (${bundleErr.code || 'ERR'}): ${bundleErr.message}`
    );
  }

  // 3. Countries (50/50 split, chunked to avoid payload limits)
  const countryRows = buildWorldCountriesList();
  for (let i = 0; i < countryRows.length; i += 60) {
    const chunk = countryRows.slice(i, i + 60);
    const { error: countryErr } = await admin
      .from('service_countries')
      .upsert(chunk, { onConflict: 'country_code' });
    if (countryErr) {
      throw new Error(
        `service_countries seed failed (${countryErr.code || 'ERR'}): ${countryErr.message}`
      );
    }
  }

  // 4. Promo codes (don't overwrite current_uses)
  for (const promo of SEED_PROMO_CODES) {
    const { error: promoErr } = await admin
      .from('service_promo_codes')
      .upsert(promo, { onConflict: 'code', ignoreDuplicates: true });
    if (promoErr) {
      throw new Error(
        `service_promo_codes seed failed (${promoErr.code || 'ERR'}): ${promoErr.message}`
      );
    }
  }

  return {
    servicesCount: serviceRows.length,
    bundlesCount: SEED_BUNDLES.length,
    countriesTotal: countryRows.length,
    countriesLiveInPerson: countryRows.filter((c) => c.in_person_available).length,
    countriesExpanding: countryRows.filter((c) => !c.in_person_available).length,
    promoCodes: SEED_PROMO_CODES.map((p) => p.code),
  };
}
