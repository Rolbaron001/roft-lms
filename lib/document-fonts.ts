import { eq } from "drizzle-orm";
import JSZip from "jszip";
import { withTenant } from "@/db/client";
import { organisations } from "@/db/schema";
import { isKeptFace, isSerifFace } from "@/lib/document-fonts-shape";

/**
 * Serif fonts out of a provider's Word and PowerPoint files, as they arrive.
 *
 * Curiosa uses sans-serif faces only (Heidi, 18 December 2026), and the
 * Foundation guidelines name them: Montserrat for headings, Open Sans for text.
 * Documents reach the platform from many hands, and a Word file can be serif
 * without anybody having chosen it: Word's older default theme sets body text
 * in Cambria, and text with no font of its own takes the document default,
 * which in several of Curiosa's files is Times New Roman.
 *
 * So for a provider with its own typeface (lib/typefaces.ts), every serif font
 * a file names becomes that typeface: the text face, or the heading face for a
 * theme's heading font. Sans-serif fonts are left as the author set them, and
 * symbol and monospaced fonts are never touched, since they carry meaning. A
 * provider with no typeface of its own gets its files exactly as uploaded.
 *
 * Only the font names change. Text, layout, colours and pictures are the
 * author's, and the file is returned untouched if it names no serif font.
 */

export type HouseFaces = { text: string; heading: string };

/** The faces a provider's documents use, or null to leave documents as they are. */
export function houseFaces(typeface: string | null | undefined): HouseFaces | null {
  if (typeface === "montserrat-open-sans") return { text: "Open Sans", heading: "Montserrat" };
  return null;
}

const WORD_PART = /^word\/(document|styles|header\d*|footer\d*|footnotes|endnotes|numbering|comments|glossary\/document|theme\/theme\d*)\.xml$/;
const SLIDE_PART = /^ppt\/(slides\/slide\d+|slideLayouts\/slideLayout\d+|slideMasters\/slideMaster\d+|notesSlides\/notesSlide\d+|notesMasters\/notesMaster\d+|theme\/theme\d+|presentation)\.xml$/;

function escape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function unescape(value: string): string {
  return value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * Beyond the serif fonts, for a one-off conversion run by a person
 * (scripts/document-fonts.mts), never for uploads: further fonts to replace,
 * and files to leave alone because of who created them. Roland, 18 December
 * 2026: Curiosa's documents move to Open Sans, except those Heidi wrote herself,
 * which keep her Calibri.
 */
export type FontOptions = {
  /** Font names, any case, replaced as well as the serif ones (e.g. Calibri). */
  alsoReplace?: string[];
  /** A file whose creator (its Word or PowerPoint properties) matches is returned untouched. */
  keepCreator?: RegExp;
};

/** One XML part with its serif fonts replaced; the count says how many. */
export function replaceSerifFonts(xml: string, faces: HouseFaces, alsoReplace: string[] = []): { xml: string; changed: number } {
  let changed = 0;
  const extra = new Set(alsoReplace.map((face) => face.trim().toLowerCase()));
  const swap = (face: string, to: string) => {
    const name = unescape(face);
    if (!name || isKeptFace(name)) return null;
    if (!isSerifFace(name) && !extra.has(name.trim().toLowerCase())) return null;
    changed++;
    return escape(to);
  };

  // A theme's heading and text fonts: <a:majorFont><a:latin typeface="Cambria"/>.
  let out = xml.replace(/(<a:(majorFont|minorFont)>\s*<a:latin\b[^>]*?\btypeface=")([^"]*)(")/g, (match, open, which, face, close) => {
    const to = swap(face, which === "majorFont" ? faces.heading : faces.text);
    return to === null ? match : `${open}${to}${close}`;
  });
  // Every other Latin face named in a drawing, slide or theme.
  out = out.replace(/(<a:latin\b[^>]*?\btypeface=")([^"]*)(")/g, (match, open, face, close) => {
    const to = swap(face, faces.text);
    return to === null ? match : `${open}${to}${close}`;
  });
  // Word's run fonts: <w:rFonts w:ascii="Times New Roman" w:hAnsi="..."/>.
  out = out.replace(/<w:rFonts\b[^>]*\/?>/g, (tag) =>
    tag.replace(/(\bw:(?:ascii|hAnsi|cs|eastAsia)=")([^"]*)(")/g, (match, open, face, close) => {
      const to = swap(face, faces.text);
      return to === null ? match : `${open}${to}${close}`;
    }),
  );
  return { xml: out, changed };
}

export type FontResult = { bytes: Uint8Array; changed: number; parts: string[]; creator?: string; kept?: boolean };

/** The creator a Word or PowerPoint file records in its properties, or "". */
export function creatorOf(coreXml: string): string {
  const match = /<dc:creator>([^<]*)<\/dc:creator>/.exec(coreXml);
  return match ? unescape(match[1]).trim() : "";
}

/**
 * A Word or PowerPoint file with its serif fonts replaced. Anything else, a
 * file that will not open, or one with nothing to change comes back as it was,
 * with `changed` at nought, so the caller can always store what it is given.
 */
export async function toHouseFonts(bytes: Uint8Array, filename: string, faces: HouseFaces | null, options: FontOptions = {}): Promise<FontResult> {
  const untouched: FontResult = { bytes, changed: 0, parts: [] };
  const extension = filename.toLowerCase().split(".").pop();
  if (!faces || (extension !== "docx" && extension !== "pptx")) return untouched;

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return untouched;
  }
  const core = zip.file("docProps/core.xml");
  const creator = core ? creatorOf(await core.async("string")) : "";
  if (options.keepCreator && creator && options.keepCreator.test(creator)) return { ...untouched, creator, kept: true };
  const pattern = extension === "docx" ? WORD_PART : SLIDE_PART;
  let changed = 0;
  const parts: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if (!pattern.test(name)) continue;
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async("string");
    const result = replaceSerifFonts(xml, faces, options.alsoReplace);
    if (result.changed === 0) continue;
    // The part's own date, so the same upload always makes the same bytes and
    // "this file is already filed" still recognises a second upload of it.
    zip.file(name, result.xml, { date: file.date });
    changed += result.changed;
    parts.push(name);
  }
  if (changed === 0) return { ...untouched, creator };
  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes: out, changed, parts, creator };
}

/** The faces a provider's uploaded documents are given, from its branding. */
export async function providerFaces(organisationId: string): Promise<HouseFaces | null> {
  const [org] = await withTenant(organisationId, (tx) =>
    tx.select({ typeface: organisations.typeface }).from(organisations).where(eq(organisations.id, organisationId)).limit(1),
  );
  return houseFaces(org?.typeface);
}

/**
 * A provider's programme document in its own faces, for the upload paths
 * (programme files, a folder import, the studio's hand-over). Never for
 * learners' evidence, which is kept exactly as submitted.
 */
export async function inProviderFonts(organisationId: string, filename: string, bytes: Uint8Array): Promise<FontResult> {
  return toHouseFonts(bytes, filename, await providerFaces(organisationId));
}
