/**
 * The Learning Material style on documents someone else wrote (Roland and
 * Heidi, 22 December 2026; lib/document-style.ts), tested on real uploaded
 * documents: the furniture and the page change, the words do not.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { headerWords, restyleSection, restyleStyles, toLearningMaterial, documentLine } from "@/lib/document-style";
import { writeDocx, p, type Look } from "@/lib/studio/ooxml";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 200]);
const LOOK: Look = {
  providerName: "Curiosa Foundation",
  ownerName: "Curiosa Foundation NPC",
  primary: "#0A2B65",
  accent: "#CB876E",
  soft: "#F6E9E4",
  headingFont: "Montserrat",
  bodyFont: "Open Sans",
  logoPng: png,
  logoAspect: 1,
  sealPng: png,
  sealAspect: 1,
};
const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name)));
const text = async (zip: JSZip, name: string) => (await zip.file(name)?.async("string")) ?? "";
const words = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

describe("the Learning Material style on an uploaded document", () => {
  it("gives a real 121151 workbook the crest, the book icon, the Copper lines and the footer, and keeps every word", async () => {
    const before = fixture("121151-su1-wb2.docx");
    const result = await toLearningMaterial(before, "CA 121151 SU1 WB2.docx", LOOK, "SAQA ID 121151 | Workbook 2", "© 2026 Curiosa Foundation NPC");
    expect(result.changed).toBe(true);
    const zip = await JSZip.loadAsync(result.bytes);
    const document = await text(zip, "word/document.xml");
    expect(words(document)).toBe(words(await text(await JSZip.loadAsync(before), "word/document.xml")));
    expect(document).toContain('<w:headerReference w:type="first" r:id="rIdLmHeaderFirst"/>');
    expect(document).toContain("<w:titlePg/>");
    expect(document).toMatch(/<w:pgSz w:w="11906" w:h="16838"\/>/);
    expect(document).toContain('w:header="567" w:footer="567"');
    expect(await text(zip, "word/lm-header-first.xml")).toContain('name="Crest"');
    expect(await text(zip, "word/lm-header.xml")).toContain('w:color="CB876E"');
    expect(await text(zip, "word/lm-footer.xml")).toContain("© 2026 Curiosa Foundation NPC");
    expect(await text(zip, "[Content_Types].xml")).toContain("/word/lm-footer.xml");
    expect(await text(zip, "word/styles.xml")).toContain("<w:widowControl/>");
  });

  it("leaves a document already in the style alone, the Studio's own and its own second pass", async () => {
    const studio = await writeDocx({ look: LOOK, title: "T", headerText: "H", footerText: "F", blocks: [p("Text")] });
    expect((await toLearningMaterial(studio, "a.docx", LOOK, "H", "F")).changed).toBe(false);
    const once = await toLearningMaterial(fixture("121151-su3-wb3.docx"), "b.docx", LOOK, "H", "F");
    expect((await toLearningMaterial(once.bytes, "b.docx", LOOK, "H", "F")).changed).toBe(false);
  });

  it("leaves anything but a Word document alone", async () => {
    expect((await toLearningMaterial(new Uint8Array([1, 2, 3]), "a.pdf", LOOK, "H", "F")).changed).toBe(false);
    expect((await toLearningMaterial(new Uint8Array([1, 2, 3]), "a.docx", LOOK, "H", "F")).changed).toBe(false);
  });

  it("keeps the author's header words as the header's line", () => {
    expect(headerWords('<w:hdr><w:p><w:r><w:t>ASSESSOR &amp; FACILITATOR GUIDE</w:t></w:r><w:r><w:tab/><w:t>WORKBOOK 1</w:t></w:r></w:p></w:hdr>')).toBe("ASSESSOR & FACILITATOR GUIDE WORKBOOK 1");
    expect(documentLine("Study Unit 3/CA 121151 SU3 WB1.docx")).toBe("CA 121151 SU3 WB1");
  });

  it("puts each section on A4 with its orientation and the schema's order", () => {
    const portrait = restyleSection('<w:sectPr><w:headerReference w:type="default" r:id="rId9"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>', true);
    expect(portrait).not.toContain("rId9");
    expect(portrait.indexOf("rIdLmHeader")).toBeLessThan(portrait.indexOf("<w:pgSz"));
    expect(portrait).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(portrait.indexOf("<w:titlePg/>")).toBeLessThan(portrait.indexOf("<w:docGrid"));
    const landscape = restyleSection('<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/></w:sectPr>', false);
    expect(landscape).toContain('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>');
    expect(landscape).not.toContain("titlePg");
    expect(landscape).not.toContain("rIdLmHeaderFirst");
  });

  it("adds widow control and paragraph spacing where the styles have none", () => {
    expect(restyleStyles("<w:styles></w:styles>")).toContain("<w:widowControl/><w:spacing w:after=\"160\"");
    const kept = restyleStyles('<w:styles><w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="240"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>');
    expect(kept).toContain('<w:spacing w:after="240"/>');
    expect(kept).toContain("<w:widowControl/>");
  });
});
