import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const funnelSans = localFont({
  src: "./fonts/funnel-sans-latin.woff2",
  weight: "300 800",
  variable: "--font-funnel",
});

export const metadata: Metadata = {
  title: "Fundraiser Transparency Ledger",
  description: "Transparent day-by-day contribution ledger, verified against imported bank statements.",
};

const THEME_COLORS = { light: "#f1f1f1", dark: "#121212" };

export async function generateViewport(): Promise<Viewport> {
  const theme = await savedTheme();
  return {
    themeColor: theme
      ? THEME_COLORS[theme]
      : [
          { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
          { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
        ],
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Rendering the saved theme on the server means the page never flashes the wrong one.
  return (
    <html lang="en" data-theme={await savedTheme()} className={funnelSans.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}

async function savedTheme() {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}
