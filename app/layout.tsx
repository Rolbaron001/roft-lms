import type { Metadata } from "next";
import { Carlito, Geist, Geist_Mono, Montserrat, Open_Sans } from "next/font/google";
import { currentLocale, currentTenant } from "@/lib/request";
import "./globals.css";
import { platformName } from "@/lib/platform";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/*
 * A provider's own typeface (lib/typefaces.ts): Montserrat headings and Open
 * Sans text, from the Curiosa Foundation guidelines. Served from this site
 * like Geist, and not preloaded, so a browser downloads them only on a
 * provider's screens that use them.
 */
const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
});

const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
});

/*
 * Carlito: Calibri's free twin, with the same letter widths, so a Word file
 * set in Calibri keeps its line and page breaks in the document reader on a
 * device without Calibri. Without it a Mac or a phone drew those documents in
 * the browser's default serif (Heidi, 18 December 2026). Not preloaded: only
 * the reader asks for it (components/page-reader.tsx).
 */
const carlito = Carlito({
  variable: "--font-carlito",
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  preload: false,
});

/**
 * The tab title carries the tenant's own name, resolved per request, so a
 * client's people never see the operator's branding on their own system. The
 * static title here is only the fallback for a page rendered outside a tenant,
 * and it names whoever operates this deployment rather than any one company.
 */
export async function generateMetadata(): Promise<Metadata> {
  const tenant = await currentTenant();
  return {
    // A colon rather than the em dash this used, which house style rules out
    // in anything the platform produces (Heidi, 21 September).
    title: tenant
      ? `${tenant.displayName}: Learning`
      : `${platformName()} Learning Management System`,
    description: tenant
      ? `Learning and competency records for ${tenant.displayName}.`
      : "Multi-tenant learning management and competency assurance.",
    /*
     * The install manifest, for a provider with offline switched on and no
     * one else. It existed from 11 September and was linked from nowhere, so
     * no phone was ever offered to install the platform, which is how the
     * ranger programme's learners were meant to take it into the field.
     */
    ...(tenant?.offlineEnabled ? { manifest: "/manifest.webmanifest" } : {}),
    /*
     * The provider's own logo in the browser tab, where one is set (28 October
     * 2026, for the Curiosa Foundation book icon); otherwise the platform's.
     */
    ...(tenant?.logoUrl ? { icons: { icon: tenant.logoUrl, apple: tenant.logoUrl } } : {}),
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      // The person's language, so a screen reader pronounces the page in it
      // and the browser does not offer to translate it (job sheet D9).
      lang={await currentLocale()}
      className={`${geistSans.variable} ${geistMono.variable} ${montserrat.variable} ${openSans.variable} ${carlito.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
