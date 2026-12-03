import type { Metadata, Viewport } from "next";
import { Aref_Ruqaa, IBM_Plex_Sans_Arabic, Reem_Kufi, Space_Grotesk } from "next/font/google";
import "./globals.css";
import "./game.css";

const body = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-body", display: "swap" });
const brand = Reem_Kufi({ subsets: ["arabic"], weight: ["500", "700"], variable: "--font-brand", display: "swap" });
const logo = Aref_Ruqaa({ subsets: ["arabic"], weight: ["700"], variable: "--font-logo", display: "block" });
const display = Space_Grotesk({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://hamma.site"),
  title: "Hama | هَمّة",
  description: "Focus deeper. Achieve more.",
  // Google Search Console ownership check (HTML tag method), set in Vercel env.
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
};

export const viewport: Viewport = { themeColor: "#070a14", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning className={`${body.variable} ${display.variable} ${brand.variable} ${logo.variable}`}>
      <body>{children}</body>
    </html>
  );
}
