/**
 * The house look a provider's typeface stands for, in one place, for its
 * documents and for pages printed from its screens (the Learning Material
 * style, 22 December 2026). Imports nothing, so a client component may use it.
 *
 * Only the Montserrat and Open Sans typeface has a house look: the Curiosa
 * Foundation's, chosen with the typeface on 1 December 2026. Every other
 * provider's documents and printed pages carry its own name and logo.
 * Neither the name nor the crest belongs in a screen component, which every
 * provider's product shares (tests/attention-mascot.test.ts).
 */
export type HouseLook = {
  /** The owner a document's footer names. */
  owner: string;
  /** The crest for a document's first page, a path under /public. */
  crest: string;
};

const HOUSE: Record<string, HouseLook> = {
  "montserrat-open-sans": { owner: "Curiosa Foundation NPC", crest: "/curiosa-logo.png" },
};

export function houseLook(typeface: string | null | undefined): HouseLook | null {
  return (typeface && HOUSE[typeface]) || null;
}
