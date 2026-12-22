/**
 * A Curiosa Foundation Word document from plain marked-up text, written by the
 * Studio's own writer (lib/studio/ooxml.ts), so it looks exactly like the
 * Studio's documents and follows Curious Clara, the Curiosa style guide
 * (`Design/Curious Clara - Style Guide.docx`). Roland, 18 December 2026: every
 * Curiosa document is made this way from now on. This is Curiosa's look, not
 * ROFT's.
 *
 *   npx tsx scripts/curiosa-doc.mts <input.md> <output.docx>
 *
 * The input, in the order it appears:
 *
 *   ---                                  optional settings, one per line
 *   title: Workbook 1: Recruitment Planning
 *   subtitle: 121151 Human Resource Management Officer
 *   header: CA 121151 SU1 WB1            page header text (default: the title)
 *   footer: © 2026 Curiosa Academy       (default: © <year> Curiosa Foundation)
 *   cover: yes                           seal, title, subtitle, then a new page
 *   contents: yes                        a contents page
 *   landscape: yes
 *   ---
 *   # 1. Major heading                   white in a Navy box
 *   ## 1.1 Paragraph heading             Navy
 *   ### 1.1.1 Sub-clause heading         Brown
 *   Text: every line is its own paragraph, so a question and each of its
 *   options (A. ... D.) stay on lines of their own, as the LMS reads them.
 *   **Bold** is the only inline mark.
 *   - A bullet                           Copper bullet
 *     - A second-level bullet            (two spaces before the dash)
 *   > **Note.** A callout                Blush box with a Copper bar
 *   | Head | Head |                      a table; the header row is Navy
 *   |---|---|
 *   | cell | cell |
 *   widths: 30 70                        on the line before a table: column shares
 *   | | |  as the header row             a details table: no header, labels on Blush
 *   \newpage                             a page break
 *
 *   declaration: I declare that ...      the learner's declaration, with lines
 *                                        for name, signature and date
 *
 * Numbers are typed (# 1. ..., 1. Question); nothing is numbered automatically,
 * so the LMS can read them. Pictures are not placed by this script: add them in
 * Word afterwards, In Line with Text.
 *
 * The Learning Material style (Heidi's example workbook, 22 December 2026)
 * comes with the writer: the crest on the first page, the book icon and the
 * Copper lines on the others, "© year Curiosa Foundation NPC" in the footer.
 * Here, too: a heading "## Activity ..." starts a new page, unless it comes
 * straight after a major heading; a question and its options A. to D. stay on
 * one page, with a line's space after the last option.
 *
 * An existing Word document put into the same style (its words untouched):
 *
 *   npx tsx scripts/curiosa-doc.mts --restyle <input.docx> <output.docx> ["header line"]
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { writeDocx, p, h1, h2, h3, grid, details, box, inline, declaration, type Look, type Block, type Para } from "../lib/studio/ooxml";
import { documentLine, toLearningMaterial } from "../lib/document-style";

const restyle = process.argv[2] === "--restyle";
const [input, output, line] = process.argv.slice(restyle ? 3 : 2);
if (!input || !output) {
  console.log("Usage: npx tsx scripts/curiosa-doc.mts <input.md> <output.docx>");
  console.log("   or: npx tsx scripts/curiosa-doc.mts --restyle <input.docx> <output.docx> [\"header line\"]");
  process.exit(1);
}

// The logos: beside the script in the packaged Claude Skill (assets/), or the
// LMS's own public folder when run from the app.
const assets = [join(import.meta.dirname, "assets"), join(import.meta.dirname, "..", "public")].find((dir) => existsSync(join(dir, "curiosa-mark.png")));
if (!assets) throw new Error("The Curiosa logo files (curiosa-mark.png, curiosa-logo.png) were not found.");
const png = async (name: string) => new Uint8Array(await readFile(join(assets, name)));
const aspect = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return view.getUint32(16) / view.getUint32(20);
};
const logoPng = await png("curiosa-mark.png");
const sealPng = await png("curiosa-logo.png");

/** The Curiosa Foundation look, as Curious Clara sets it. */
export const CURIOSA: Look = {
  providerName: "Curiosa Foundation",
  primary: "#0A2B65",
  accent: "#CB876E",
  soft: "#FBF3F2",
  secondary: "#74423F",
  text: "#1C1C1C",
  headingFont: "Montserrat",
  bodyFont: "Open Sans",
  logoPng,
  logoAspect: aspect(logoPng),
  sealPng,
  sealAspect: aspect(sealPng),
  ownerName: "Curiosa Foundation NPC",
};
const FOOTER = `© ${new Date().getFullYear()} Curiosa Foundation NPC`;

if (restyle) {
  const result = await toLearningMaterial(new Uint8Array(await readFile(input)), basename(input), CURIOSA, line ?? documentLine(input), FOOTER);
  await writeFile(output, result.bytes);
  console.log(result.changed ? `restyled ${output}` : `left as it was (${result.reason}): ${output}`);
  process.exit(0);
}

const source = (await readFile(input, "utf8")).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
let lines = source.split("\n");

const settings: Record<string, string> = {};
if (lines[0]?.trim() === "---") {
  const end = lines.indexOf("---", 1);
  if (end > 0) {
    for (const line of lines.slice(1, end)) {
      const match = /^([a-z]+):\s*(.*)$/i.exec(line.trim());
      if (match) settings[match[1].toLowerCase()] = match[2].trim();
    }
    lines = lines.slice(end + 1);
  }
}
const yes = (key: string) => /^(yes|true|y|1)$/i.test(settings[key] ?? "");
const title = settings.title ?? "Untitled";

const bullet = (text: string, level: number): Para => ({
  kind: "p",
  runs: [{ text: "\u2022  ", colour: CURIOSA.accent, bold: true }, ...inline(text)],
  indent: 0.63 * level,
  after: 3,
});
const cells = (row: string) =>
  row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim().replace(/<br\s*\/?>/gi, "\n"));

const blocks: Block[] = [];
if (yes("cover")) {
  blocks.push({ kind: "logo", widthCm: 5, seal: true }, p(title, { style: "Title", align: "center" }));
  if (settings.subtitle) blocks.push(p(settings.subtitle, { style: "Subtitle", align: "center" }));
  blocks.push({ kind: "pageBreak" });
} else {
  blocks.push(p(title, { style: "Title" }));
  if (settings.subtitle) blocks.push(p(settings.subtitle, { style: "Subtitle" }));
}
if (yes("contents")) blocks.push({ kind: "toc", title: "Contents" });

let widths: number[] | null = null;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const trimmed = line.trim();
  if (!trimmed) {

    continue;
  }
  if (trimmed === "\\newpage") {

    blocks.push({ kind: "pageBreak" });
    continue;
  }
  const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
  if (heading) {
    const make = [h1, h2, h3][heading[1].length - 1];
    const made = make(heading[2]);
    // Every activity on a new page (Heidi, 21 December 2026), unless its section's heading has just started one.
    const previous = blocks[blocks.length - 1];
    const afterSection = previous?.kind === "p" && previous.style === "Heading1";
    if (heading[1].length === 2 && /^Activity\b/i.test(heading[2]) && !afterSection && blocks.length > 2) made.pageBreakBefore = true;
    blocks.push(made);
    continue;
  }
  const declared = /^declaration:\s*(.+)$/i.exec(trimmed);
  if (declared) {
    blocks.push(declaration(declared[1], CURIOSA));
    continue;
  }
  const share = /^widths:\s*([\d\s,]+)$/i.exec(trimmed);
  if (share) {

    widths = share[1].split(/[\s,]+/).filter(Boolean).map(Number);
    continue;
  }
  const item = /^(\s*)[-*]\s+(.*)$/.exec(line);
  if (item) {

    blocks.push(bullet(item[2], item[1].length >= 2 ? 2 : 1));
    continue;
  }
  if (trimmed.startsWith(">")) {

    const quoted: string[] = [];
    while (i < lines.length && lines[i].trim().startsWith(">")) quoted.push(lines[i++].trim().replace(/^>\s?/, ""));
    i--;
    const paras = quoted.join("\n").split(/\n\s*\n/).map((text) => text.replace(/\n/g, " ").trim()).filter(Boolean);
    blocks.push(box(paras, CURIOSA));
    continue;
  }
  if (trimmed.startsWith("|")) {

    const rows: string[][] = [];
    while (i < lines.length && lines[i].trim().startsWith("|")) {
      const row = lines[i++].trim();
      if (!/^\|?[\s:|-]+\|?$/.test(row) || !row.includes("-")) rows.push(cells(row));
    }
    i--;
    const [head, ...body] = rows;
    const columns = Math.max(...rows.map((row) => row.length));
    const shares = widths && widths.length === columns ? widths : Array(columns).fill(1);
    widths = null;
    if (head.every((cell) => !cell)) {
      if (columns === 2) blocks.push(details(body.map((row) => [row[0] ?? "", row[1] ?? ""] as [string, string]), CURIOSA, shares as [number, number]));
      else blocks.push(grid(shares, null, body, CURIOSA));
    } else {
      blocks.push(grid(shares, head, body, CURIOSA));
    }
    continue;
  }
  // An option line (A. ...) sits close under its question, and the question
  // and its options stay on one page, with a line's space after the last
  // (Heidi, 21 December 2026).
  if (/^[A-H][.)]\s/.test(trimmed)) {
    const previous = blocks[blocks.length - 1];
    if (previous?.kind === "p") previous.keepNext = true;
    const last = !/^[A-H][.)]\s/.test(lines[i + 1]?.trim() ?? "");
    blocks.push(p(trimmed, { after: last ? 10 : 1, indent: 0.63, keepNext: !last }));
    continue;
  }
  blocks.push(p(trimmed));
}

const bytes = await writeDocx({
  look: CURIOSA,
  title,
  headerText: settings.header ?? title,
  footerText: settings.footer ?? FOOTER,
  landscape: yes("landscape"),
  blocks,
});
await writeFile(output, bytes);
console.log(`written ${output} (${Math.round(bytes.byteLength / 1024)} KB)`);
process.exit(0);
