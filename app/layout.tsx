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
import { ForceLogoutListener } from "../components/auth/ForceLogoutListener";
import { GlobalAdminBanner } from "../components/admin/GlobalAdminBanner";
import { GeoSync } from "../components/geo/GeoSync";

const SITE_URL = "https://www.horpal.com";
const DEFAULT_TITLE =
  "HorPal — Global Chat, Affiliate Marketing, HorPal AI & Services";
const DEFAULT_DESCRIPTION =
  "HorPal (horpal.com) is the official global platform for Global Chat & Live, Affiliate Marketing, HorPal AI Studio, and escrow-protected HorPal Services.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | HorPal",
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: "HorPal",
  authors: [{ name: "HorPal", url: SITE_URL }],
  creator: "HorPal",
  publisher: "HorPal",
  keywords: [
    "HorPal",
    "horpal.com",
    "Global Chat",
    "Live Video Streaming",
    "Affiliate Marketing",
    "Digital Product Marketplace",
    "HorPal AI Studio",
    "HorPal Services",
    "Escrow Protected Services",
    "Nanny and House Help Services",
    "Vetted Digital and Local Specialists",
  ],
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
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
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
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
      email: "horpalservice@gmail.com",
      sameAs: [],
      description:
        "HorPal (horpal.com) is the official global platform operating four independent ecosystems: Global Chat (with strict 13–17 Teen Safe Space and 18+ Adult separation), Affiliate Marketing (digital product marketplace and partner program), HorPal AI Studio (conversational AI, image, and media workspace), and HorPal Services (21 escrow-protected remote and local services across 4 luxury categories with 4-digit Safe-Handshake PIN verification).",
      contactPoint: [
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: "horpalservice@gmail.com",
          availableLanguage: ["English"],
        },
      ],
      knowsAbout: [
        "Global Social Networking",
        "Live Video Streaming",
        "Affiliate Marketing",
        "Artificial Intelligence Studio",
        "Escrow-Protected Digital and Local Services",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "HorPal",
      alternateName: ["horpal.com", "HorPal Platform", "HorPal App"],
      description: DEFAULT_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en-US",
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
                  <GlobalAdminEnforcer />
                  <ForceLogoutListener />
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
