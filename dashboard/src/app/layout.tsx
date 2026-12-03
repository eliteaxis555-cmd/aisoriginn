import type { Metadata } from "next";
import { Inter, Noto_Sans_Telugu } from "next/font/google";

import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const notoTelugu = Noto_Sans_Telugu({
  subsets: ["telugu"],
  variable: "--font-noto-telugu",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Vaani — Voice agent console",
    template: "%s · Vaani",
  },
  description:
    "Campaigns, leads, calls, appointments and agent configuration for a Telugu voice agent.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${notoTelugu.variable} font-sans`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
