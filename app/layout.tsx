import "./globals.css";
import { WalletProvider } from "../context/WalletContext";
import { CallProvider } from "../context/CallContext";
import { GlobalCallManager } from "../components/call/GlobalCallManager";
import { AuthProvider } from "../context/AuthContext";
import { NotificationProvider } from "../context/NotificationContext";
import { CurrencyProvider } from "../components/CurrencyProvider";
import { Toaster } from "react-hot-toast";
import { Metadata, Viewport } from "next";
import { SmartInstallBanner } from "../components/SmartInstallBanner";
import { PwaInstallPrompt } from "../components/PwaInstallPrompt";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { GlobalAdminEnforcer } from "../components/admin/GlobalAdminEnforcer";
import { GlobalAdminBanner } from "../components/admin/GlobalAdminBanner";
import { GeoSync } from "../components/geo/GeoSync";
import IncomingCallOverlay from "../components/IncomingCallOverlay";

const SITE_URL = "https://horpal.com";
const DEFAULT_TITLE =
  "HorPal — Global Chat, Affiliate Marketing, HorPal AI & HorPal Services";
const DEFAULT_DESCRIPTION =
  "HorPal unites Global Chat, Affiliate Marketing, HorPal AI, and HorPal Services in one luxury platform — connect worldwide, create with AI, and hire vetted pros.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | HorPal",
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: "HorPal",
  keywords: [
    "HorPal",
    "Global Chat",
    "Affiliate Marketing",
    "HorPal AI",
    "HorPal Services",
    "verified global specialists",
    "AI studio",
    "partner hub",
    "escrow marketplace",
  ],
  alternates: {
    canonical: SITE_URL,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    url: SITE_URL,
    siteName: "HorPal",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/icon-512x512.png",
        width: 512,
        height: 512,
        alt: "HorPal — Global Chat, Affiliate Marketing, HorPal AI & HorPal Services",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/icon-512x512.png"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "HorPal",
  },
  icons: {
    icon: [
      { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  themeColor: "#050507",
  viewportFit: "cover",
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "HorPal",
      url: SITE_URL,
      logo: `${SITE_URL}/icon-512x512.png`,
      description: DEFAULT_DESCRIPTION,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "HorPal",
      description: DEFAULT_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en-US",
    },
    {
      "@type": "ItemList",
      "@id": `${SITE_URL}/#pillars`,
      name: "HorPal Core Pillars",
      itemListElement: [
        {
          "@type": "SiteNavigationElement",
          position: 1,
          name: "Global Chat",
          description:
            "Worldwide messaging, live streaming, voice & video calls, and verified social discovery.",
          url: `${SITE_URL}/`,
        },
        {
          "@type": "SiteNavigationElement",
          position: 2,
          name: "Affiliate Marketing",
          description:
            "High-commission digital products, creator partner tools, and global affiliate hub.",
          url: `${SITE_URL}/affiliate`,
        },
        {
          "@type": "SiteNavigationElement",
          position: 3,
          name: "HorPal AI",
          description:
            "Advanced AI studio for instant answers, writing, visuals, and creative workflows.",
          url: `${SITE_URL}/horpal-ai`,
        },
        {
          "@type": "SiteNavigationElement",
          position: 4,
          name: "HorPal Services",
          description:
            "Verified global digital pros and on-demand local specialists with escrow protection.",
          url: `${SITE_URL}/services`,
        },
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      </head>
      <body>
        <div className="cinematic-bg" />
        <CurrencyProvider>
          <AuthProvider>
            <NotificationProvider>
              <WalletProvider>
                <CallProvider>
                  {children}
                  <GlobalCallManager />
                  <IncomingCallOverlay />
                  <GlobalAdminEnforcer />
                  <GeoSync />
                  <GlobalAdminBanner />
                  <Toaster position="top-right" />
                  <SmartInstallBanner />
                  <PwaInstallPrompt />
                  <ServiceWorkerRegister />
                </CallProvider>
              </WalletProvider>
            </NotificationProvider>
          </AuthProvider>
        </CurrencyProvider>
      </body>
    </html>
  );
}
