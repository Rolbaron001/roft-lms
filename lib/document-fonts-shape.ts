/**
 * Fonts in documents: which are serif, and how the reader draws the ones a
 * device may not have. Imports nothing, so the document reader in the browser
 * can use it (see the note on client components in CLAUDE.md).
 *
 * Heidi, 18 December 2026: documents written in Calibri appeared in a serif
 * face once on the platform. The files were right; the reader passed "Calibri"
 * to the browser, and a Mac or a phone without Calibri fell back to its
 * default, which is a serif. So every font a document names is now followed by
 * a face this site serves itself, and then by the generic family the named
 * font belongs to, never the browser's default.
 */

/** Serif faces common in Word and PowerPoint files, lower case. */
const SERIF_FACES = [
  "times new roman",
  "times",
  "cambria",
  "georgia",
  "garamond",
  "book antiqua",
  "palatino",
  "palatino linotype",
  "bookman old style",
  "century schoolbook",
  "constantia",
  "baskerville old face",
  "minion pro",
  "liberation serif",
  "dejavu serif",
  "noto serif",
  "pt serif",
  "merriweather",
  "playfair display",
  "lora",
  "serif",
];

/** Symbol and monospaced faces, never changed: they carry meaning, not style. */
const KEEP_FACES = ["symbol", "wingdings", "webdings", "cambria math", "courier", "courier new", "consolas", "monospace"];

function bare(name: string): string {
  return name.trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
}

export function isSerifFace(name: string): boolean {
  const face = bare(name);
  return SERIF_FACES.includes(face) || (/\bserif\b/.test(face) && !/\bsans\b/.test(face));
}

export function isKeptFace(name: string): boolean {
  return KEEP_FACES.includes(bare(name));
}

/** Faces this site serves itself, by the name a document uses for them. */
const SERVED: Record<string, string> = {
  calibri: "var(--font-carlito)",
  carlito: "var(--font-carlito)",
  "open sans": "var(--font-open-sans)",
  montserrat: "var(--font-montserrat)",
};

/**
 * A CSS font-family value as a document asked for it, made safe to draw: the
 * named fonts first, as written, then the served twin of the first one this
 * site has, then the generic family. A serif document stays serif and
 * everything else ends in sans-serif, so a missing font is never replaced by
 * the browser's default serif.
 */
export function readerFontFamily(value: string): string {
  const names = value
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
  if (names.length === 0) return value;
  const generic = names.map(bare).find((one) => ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"].includes(one));
  const kept = names.filter((one) => !["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"].includes(bare(one)));
  const served = kept.map((one) => SERVED[bare(one)]).find(Boolean);
  const family = generic ?? (kept.length > 0 && isSerifFace(kept[0]) ? "serif" : kept.length > 0 && isKeptFace(kept[0]) && /courier|consolas/.test(bare(kept[0])) ? "monospace" : "sans-serif");
  return [...kept, ...(served ? [served] : []), family].join(", ");
}

/**
 * Every font-family declaration in a block of CSS, made safe the same way,
 * and the theme's heading and text fonts, which the Word reader passes as
 * custom properties (`--docx-minorHAnsi-font: Calibri`) and uses first.
 */
export function readerStylesheet(css: string): string {
  const themed = css.replace(/(--docx-[A-Za-z]+-font\s*:\s*)([^;}]+)/g, (_match, open: string, value: string) => `${open}${readerFontFamily(value.trim())}`);
  return themed.replace(/font-family\s*:\s*([^;}]+)/gi, (_match, value: string) => {
    const important = /!important\s*$/i.test(value);
    const clean = value.replace(/!important\s*$/i, "").trim();
    return `font-family: ${readerFontFamily(clean)}${important ? " !important" : ""}`;
  });
}
