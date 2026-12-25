import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "HorPal AI — Next-Gen Creative & Reasoning AI Studio",
  description:
    "Advanced AI studio for instant answers, code architecture, business strategy, writing, visuals, and creative workflows inside HorPal.",
  alternates: {
    canonical: "/horpal-ai",
  },
  openGraph: {
    title: "HorPal AI — Next-Gen Creative & Reasoning AI Studio | HorPal",
    description:
      "Your executive AI workspace for reasoning, software architecture, strategy blueprints, research, and studio-grade creative workflows.",
    url: "https://horpal.com/horpal-ai",
    siteName: "HorPal",
    type: "website",
  },
};

export default function HorPalAiLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
