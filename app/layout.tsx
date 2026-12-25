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

export const metadata: Metadata = {
  openGraph: {
    title: "HorPal — Make Friends, Go Live, Services & Earn | horpal.com",
    description: "HorPal",
    url: "https://horpal.com",
    siteName: "HorPal"
  },
  twitter: {
    title: "HorPal — Make Friends, Go Live, Services & Earn | horpal.com",
    description: "HorPal"
  },
  title: "HorPal — Make Friends, Go Live, Services & Earn | horpal.com",
  description: "HorPal",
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
  themeColor: "#060608",
  viewportFit: "cover",
};


export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
