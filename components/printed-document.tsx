import type { ReactNode } from "react";
import type { TenantIdentity } from "@/lib/tenant";

/**
 * A document the LMS prints or saves as PDF, in the Learning Material style
 * (Roland and Heidi, 22 December 2026: every document the Studio and the LMS
 * make looks like Heidi's example workbook; lib/studio/ooxml.ts for Word).
 *
 * On paper only, nothing changes on screen:
 *  - the first page: the crest in its top right corner (the logo where the
 *    provider has no crest), and no book icon;
 *  - every other page: the document's line on the right of the header, a thin
 *    line in the provider's accent under it with space before the text;
 *  - every page: a thin accent line over the footer, "© year owner" on the
 *    left and "Page n of m" on the right;
 *  - A4, 2 cm side margins.
 *
 * The header and footer sit in the page's margin boxes. The book icon the
 * Word documents carry on the left of the header is left off paper printed
 * from a screen: a margin box cannot hold a picture, and Chrome prints a
 * picture fixed in the margin at the foot of the page as well as the top
 * (tried 22 December 2026). Tested in Chrome and Edge, which Curiosa's people
 * use; another browser may print the page without the header line or the page
 * count, never without the text.
 */
export function PrintedDocument({ tenant, line, children }: { tenant: TenantIdentity; line: string; children: ReactNode }) {
  // The Foundation typeface stands for the Foundation look, as in the Studio (lib/document-style.ts).
  const foundation = tenant.typeface === "montserrat-open-sans";
  const owner = foundation ? "Curiosa Foundation NPC" : tenant.displayName;
  const crest = foundation ? "/curiosa-logo.png" : tenant.logoUrl;
  const accent = /^#[0-9a-f]{3,8}$/i.test(tenant.accentColour) ? tenant.accentColour : "#5F6B7A";
  const quoted = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
  const small = `font-family: var(--font-body, 'Open Sans'), sans-serif; font-size: 8pt; color: #5F6B7A;`;
  const css = `
.printed-only { display: none; }
@media print {
  /* Only the document on paper: the menu bar, the page list and the rest of the screen stay off it. */
  [data-shell]:has(.printed-document) { background: #fff !important; min-height: 0; }
  [data-shell]:has(.printed-document) > :not(main) { display: none !important; }
  [data-shell]:has(.printed-document) > main { padding: 0; margin: 0; max-width: none; }
  .printed-only { display: block; }
  .printed-crest { float: right; width: 3.18cm; height: 3.18cm; object-fit: contain; margin: 0 0 0.3cm 0.4cm; }
}
@page {
  size: A4;
  margin: 2.9cm 2cm 2.6cm 2cm;
  @top-right { content: ${quoted(line)}; ${small} vertical-align: bottom; padding-bottom: 4pt; border-bottom: 0.25pt solid ${accent}; margin-bottom: 0.45cm; }
  @top-left { content: ""; border-bottom: 0.25pt solid ${accent}; margin-bottom: 0.45cm; }
  @bottom-left { content: ${quoted(`© ${new Date().getFullYear()} ${owner}`)}; ${small} vertical-align: top; padding-top: 4pt; border-top: 0.25pt solid ${accent}; margin-top: 0.45cm; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); ${small} vertical-align: top; padding-top: 4pt; border-top: 0.25pt solid ${accent}; margin-top: 0.45cm; }
}
@page :first {
  @top-right { content: none; border: none; }
  @top-left { content: none; border: none; }
}`;
  return (
    <div className="printed-document">
      <style>{css}</style>
      {/* eslint-disable-next-line @next/next/no-img-element -- printed only, never on screen. */}
      {crest ? <img src={crest} alt="" aria-hidden className="printed-only printed-crest" /> : null}
      {children}
    </div>
  );
}
