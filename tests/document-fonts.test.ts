/**
 * Serif fonts out of uploaded documents, and the reader never falling back to
 * the browser's serif (Heidi, 18 December 2026). Run against Curiosa's own
 * files: the 121151 workbook asks for Cambria as its body font through Word's
 * theme, and the SP220320 workbook does the same with Calibri in its Normal
 * style on top.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { houseFaces, replaceSerifFonts, toHouseFonts } from "@/lib/document-fonts";
import { isSerifFace, readerFontFamily, readerStylesheet } from "@/lib/document-fonts-shape";

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests", "fixtures", name)));
const faces = { text: "Open Sans", heading: "Montserrat" };

async function fontsOf(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const found: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if (!/^(word|ppt)\/.*\.xml$/.test(name) || /fontTable/.test(name)) continue;
    const xml = await zip.file(name)!.async("string");
    for (const m of xml.matchAll(/w:(?:ascii|hAnsi)="([^"]+)"/g)) found.push(m[1]);
    for (const m of xml.matchAll(/<a:latin\b[^>]*\btypeface="([^"]*)"/g)) found.push(m[1]);
  }
  return found;
}

describe("serif faces", () => {
  it("knows the serif faces Word files use and leaves sans-serif alone", () => {
    for (const face of ["Times New Roman", "Cambria", "Georgia", "Garamond", "Liberation Serif"]) expect(isSerifFace(face)).toBe(true);
    for (const face of ["Calibri", "Arial", "Open Sans", "Montserrat", "Noto Sans", "Liberation Sans", "Cambria Math"]) expect(isSerifFace(face)).toBe(false);
  });
});

describe("the provider's faces", () => {
  it("are Open Sans and Montserrat for the Foundation typeface, and nothing otherwise", () => {
    expect(houseFaces("montserrat-open-sans")).toEqual(faces);
    expect(houseFaces(null)).toBeNull();
    expect(houseFaces("something-else")).toBeNull();
  });
});

describe("replacing serif fonts in one part", () => {
  it("turns a theme's serif heading and text fonts into the provider's", () => {
    const theme = '<a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Times New Roman" panose="0"/></a:minorFont>';
    const { xml, changed } = replaceSerifFonts(theme, faces);
    expect(changed).toBe(2);
    expect(xml).toContain('<a:majorFont><a:latin typeface="Montserrat"/>');
    expect(xml).toContain('<a:minorFont><a:latin typeface="Open Sans" panose="0"/>');
  });

  it("changes serif run fonts and keeps sans-serif, symbol and monospaced ones", () => {
    const runs = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/><w:rFonts w:ascii="Courier New"/>';
    const { xml, changed } = replaceSerifFonts(runs, faces);
    expect(changed).toBe(3);
    expect(xml).not.toContain("Times New Roman");
    expect(xml).toContain('w:ascii="Calibri"');
    expect(xml).toContain('w:ascii="Symbol"');
    expect(xml).toContain('w:ascii="Courier New"');
  });

  it("changes nothing in a part with no serif font", () => {
    const xml = '<w:rFonts w:ascii="Arial"/><a:latin typeface="Open Sans"/>';
    expect(replaceSerifFonts(xml, faces)).toEqual({ xml, changed: 0 });
  });
});

describe("a whole document", () => {
  it("takes Cambria out of the 121151 workbook and keeps its Calibri", async () => {
    const before = fixture("121151-su1-wb2.docx");
    expect((await fontsOf(before)).some(isSerifFace)).toBe(true);
    const result = await toHouseFonts(before, "CA 121151 SU1 WB2.docx", faces);
    expect(result.changed).toBeGreaterThan(0);
    const after = await fontsOf(result.bytes);
    expect(after.filter(isSerifFace)).toEqual([]);
    expect(after).toContain("Open Sans");
    // The text itself is not touched.
    const text = async (bytes: Uint8Array) => (await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(await text(result.bytes)).toBe(await text(before));
  });

  it("does the same for the SP220320 workbook", async () => {
    const result = await toHouseFonts(fixture("SP220320-workbook-A.docx"), "Formative_Workbook_Part_A.docx", faces);
    expect(result.changed).toBeGreaterThan(0);
    expect((await fontsOf(result.bytes)).filter(isSerifFace)).toEqual([]);
  });

  it("replaces Calibri as well when asked, and leaves a file its named creator wrote (Roland, 18 December)", async () => {
    const before = fixture("121151-su1-wb2.docx");
    const converted = await toHouseFonts(before, "CA 121151 SU1 WB2.docx", faces, { alsoReplace: ["Calibri", "Calibri Light"] });
    const after = await fontsOf(converted.bytes);
    expect(after.filter((face) => /^calibri/i.test(face))).toEqual([]);
    expect(after.filter(isSerifFace)).toEqual([]);

    // The same file, recorded as created by Heidi, is hers and keeps its fonts.
    const zip = await JSZip.loadAsync(before);
    const core = (await zip.file("docProps/core.xml")!.async("string")).replace(/<dc:creator>[^<]*<\/dc:creator>|<dc:creator\/>/, "").replace("</cp:coreProperties>", "<dc:creator>Heidi D. Edwards</dc:creator></cp:coreProperties>");
    zip.file("docProps/core.xml", core);
    const hers = await zip.generateAsync({ type: "uint8array" });
    const kept = await toHouseFonts(hers, "CA 121151 SU1 WB2.docx", faces, { alsoReplace: ["Calibri"], keepCreator: /heidi/i });
    expect(kept).toMatchObject({ kept: true, changed: 0, creator: "Heidi D. Edwards" });
    expect(kept.bytes).toBe(hers);
  });

  it("leaves Calibri alone unless asked, as every upload does", () => {
    const runs = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>';
    expect(replaceSerifFonts(runs, faces).changed).toBe(0);
    expect(replaceSerifFonts(runs, faces, ["calibri"]).xml).toBe('<w:rFonts w:ascii="Open Sans" w:hAnsi="Open Sans"/>');
  });

  it("leaves a document alone for a provider with no typeface of its own", async () => {
    const before = fixture("121151-su1-wb2.docx");
    const result = await toHouseFonts(before, "CA 121151 SU1 WB2.docx", null);
    expect(result.changed).toBe(0);
    expect(result.bytes).toBe(before);
  });

  it("leaves a PDF, and anything that is not a document, as it was", async () => {
    const pdf = fixture("121151-curriculum.pdf");
    expect((await toHouseFonts(pdf, "curriculum.pdf", faces)).bytes).toBe(pdf);
    const junk = new Uint8Array([1, 2, 3]);
    expect((await toHouseFonts(junk, "broken.docx", faces)).bytes).toBe(junk);
  });

  it("reads a slide deck without breaking it", async () => {
    const result = await toHouseFonts(fixture("SP260508-KM1-KT4.pptx"), "RPL KM1 KT4.pptx", faces);
    const zip = await JSZip.loadAsync(result.bytes);
    expect(zip.file("ppt/presentation.xml")).not.toBeNull();
    expect((await fontsOf(result.bytes)).filter(isSerifFace)).toEqual([]);
  });
});

describe("the reader's fonts", () => {
  it("follows Calibri with its served twin and sans-serif, never the browser's default", () => {
    expect(readerFontFamily("Calibri")).toBe("Calibri, var(--font-carlito), sans-serif");
    expect(readerFontFamily("'Open Sans'")).toBe("'Open Sans', var(--font-open-sans), sans-serif");
    expect(readerFontFamily("Arial")).toBe("Arial, sans-serif");
  });

  it("keeps a serif document serif and a generic family where one was given", () => {
    expect(readerFontFamily("Times New Roman")).toBe("Times New Roman, serif");
    expect(readerFontFamily("Calibri, sans-serif")).toBe("Calibri, var(--font-carlito), sans-serif");
  });

  it("rewrites every font-family in a stylesheet", () => {
    const css = ".docx { font-family: Calibri; font-size: 11pt } p.x { font-family: 'Times New Roman' !important; }";
    const out = readerStylesheet(css);
    expect(out).toContain("font-family: Calibri, var(--font-carlito), sans-serif;");
    expect(out).toContain("font-family: 'Times New Roman', serif !important;");
  });

  it("makes the theme's fonts safe too, since the reader uses them first", () => {
    const css = ".docx { --docx-majorHAnsi-font: Cambria; --docx-minorHAnsi-font: Calibri }";
    const out = readerStylesheet(css);
    expect(out).toContain("--docx-majorHAnsi-font: Cambria, serif;");
    expect(out).toContain("--docx-minorHAnsi-font: Calibri, var(--font-carlito), sans-serif}");
  });
});
