import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined,
  title: "Talk to Priya — live Telugu voice agent",
  description:
    "Try a real Telugu AI voice agent in your browser. No signup, no app — click once and speak.",
  robots: { index: true, follow: true },
  openGraph: {
    title: "Talk to Priya — live Telugu voice agent",
    description: "Try a real Telugu AI voice agent in your browser. No signup, no app.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#020617",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="te-IN">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
