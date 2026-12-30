import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "HorPal AI Studio — Conversational AI, Image & Media Workspace",
  description:
    "HorPal AI Studio is an integrated workspace for conversational AI assistance, writing, research, coding support, image generation, and creative media tools on HorPal.",
  alternates: {
    canonical: "/horpal-ai",
  },
  openGraph: {
    title: "HorPal AI Studio — Conversational AI, Image & Media Workspace | HorPal",
    description:
      "HorPal AI Studio is an integrated workspace for conversational AI assistance, writing, research, coding support, image generation, and creative media tools on HorPal.",
    url: "https://www.horpal.com/horpal-ai",
    siteName: "HorPal",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "HorPal AI Studio — Conversational AI, Image & Media Workspace | HorPal",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "HorPal AI Studio — Conversational AI, Image & Media Workspace | HorPal",
    description:
      "HorPal AI Studio is an integrated workspace for conversational AI assistance, writing, research, coding support, image generation, and creative media tools on HorPal.",
    images: ["/opengraph-image"],
  },
};

export default function HorPalAiLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
