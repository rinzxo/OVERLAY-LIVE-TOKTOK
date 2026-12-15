import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Fredoka } from "next/font/google";
import "./globals.css";

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-display-condensed",
});

const fredoka = Fredoka({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-score-rounded",
});

export const metadata: Metadata = {
  title: "Futsal Live Studio — Tournament & TikTok 9:16 Overlay",
  description:
    "Fullstack Futsal Tournament Bracket Scanner, Mobile Admin Controller, and Transparent 9:16 TikTok LIVE Overlay",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${barlowCondensed.variable} ${fredoka.variable}`}>
      <body className="antialiased font-sans">{children}</body>
    </html>
  );
}

