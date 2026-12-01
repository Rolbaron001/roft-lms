/**
 * The typeface a provider's screens use (1 December 2026, for Curiosa
 * Foundation, whose guidelines set Montserrat for headings and Open Sans for
 * body text). A provider setting beside its colours, so one provider's
 * typeface never reaches another's screens; null keeps the platform's own.
 *
 * Imports nothing, so the branding form in the browser can use it. The fonts
 * themselves are loaded in app/layout.tsx and only downloaded by a browser
 * that is shown them.
 */
export const TYPEFACES = ["montserrat-open-sans"] as const;
export type Typeface = (typeof TYPEFACES)[number];

export function isTypeface(value: unknown): value is Typeface {
  return typeof value === "string" && (TYPEFACES as readonly string[]).includes(value);
}

/**
 * The style that applies a provider's typeface: body text on the wrapper,
 * and headings through --font-heading (app/globals.css). Empty for the
 * platform's own.
 */
export function typefaceStyle(typeface: string | null | undefined): Record<string, string> {
  if (typeface === "montserrat-open-sans") {
    return {
      fontFamily: "var(--font-open-sans), system-ui, sans-serif",
      "--font-heading": "var(--font-montserrat), var(--font-open-sans), system-ui, sans-serif",
      // Headings in the provider's main colour, as the Foundation's
      // guidelines set them (Navy).
      "--heading-colour": "var(--brand-primary)",
    };
  }
  return {};
}
