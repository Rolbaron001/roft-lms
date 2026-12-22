import JSZip from "jszip";
import { A4, MARGIN, pageFurniture, type Look } from "./studio/ooxml";

/**
 * The Learning Material style on a Word file someone else wrote (Roland and
 * Heidi, 22 December 2026: every document on the LMS, not only what the Studio
 * writes, looks like Heidi's example workbook).
 *
 * What changes is the page's furniture and its rules, never the text:
 *  - the headers and footers are replaced by the Learning Material ones: the
 *    crest in the first page's top right corner, the book icon and the
 *    document's line on every other page, a thin Copper line under the header
 *    and over the footer with an empty line beside the text, and
 *    "© year Curiosa Foundation NPC" with "Page n of m" at the foot;
 *  - the page is A4 with 2 cm margins (110 of the 127 Design documents were on
 *    US Letter, 18 December 2026);
 *  - no widows or orphans, and space after a paragraph where the file set none.
 *
 * A header the author wrote keeps its words: they become the header's line.
 * Learners' evidence is never touched; this is for a provider's own programme
 * documents only. A file already in the style (the Studio's own) is left alone.
 */

const HEADER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/header";
const FOOTER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer";
const IMAGE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const HEADER_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml";
const FOOTER_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml";

export type StyleResult = { bytes: Uint8Array; changed: boolean; reason?: string };

/** The words of a header part, as one line: what its author wrote there. */
export function headerWords(xml: string): string {
  return xml
    .split(/<\/w:p>/)
    .map((para) =>
      [...para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)]
        .map((m) => (m[0] === "<w:tab/>" ? " " : m[1]))
        .join("")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join(" | ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/** The sectPr's children in the order the schema wants after the references. */
const AFTER_TITLE_PG = /<w:(textDirection|bidi|rtlGutter|docGrid|printerSettings|sectPrChange)\b/;

/** One section's properties in the style: our references first, A4, 2 cm margins, a first page of its own where `first`. */
export function restyleSection(sectPr: string, first: boolean): string {
  const open = /^<w:sectPr\b[^>]*>/.exec(sectPr)?.[0] ?? "<w:sectPr>";
  let inner = sectPr.slice(open.length, sectPr.length - "</w:sectPr>".length);
  inner = inner.replace(/<w:(headerReference|footerReference)\b[^>]*\/>/g, "").replace(/<w:titlePg(?:\s[^>]*)?\/>/g, "");
  // A4, keeping the page's orientation.
  const size = /<w:pgSz\b[^>]*\/>/.exec(inner)?.[0];
  const landscape = !!size && (/w:orient="landscape"/.test(size) || Number(/w:w="(\d+)"/.exec(size)?.[1]) > Number(/w:h="(\d+)"/.exec(size)?.[1]));
  const pgSz = `<w:pgSz w:w="${landscape ? A4.h : A4.w}" w:h="${landscape ? A4.w : A4.h}"${landscape ? ' w:orient="landscape"' : ""}/>`;
  const pgMar = `<w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="567" w:footer="567" w:gutter="0"/>`;
  inner = size ? inner.replace(size, pgSz) : pgSz + inner;
  inner = /<w:pgMar\b[^>]*\/>/.test(inner) ? inner.replace(/<w:pgMar\b[^>]*\/>/, pgMar) : inner.replace(pgSz, pgSz + pgMar);
  const refs = `<w:headerReference w:type="default" r:id="rIdLmHeader"/>${first ? '<w:headerReference w:type="first" r:id="rIdLmHeaderFirst"/>' : ""}<w:footerReference w:type="default" r:id="rIdLmFooter"/>${first ? '<w:footerReference w:type="first" r:id="rIdLmFooter"/>' : ""}`;
  if (first) {
    const at = AFTER_TITLE_PG.exec(inner);
    inner = at ? `${inner.slice(0, at.index)}<w:titlePg/>${inner.slice(at.index)}` : `${inner}<w:titlePg/>`;
  }
  return `${open}${refs}${inner}</w:sectPr>`;
}

/** No widows or orphans anywhere, and space after a paragraph where the file sets none. */
export function restyleStyles(xml: string): string {
  const defaults = "<w:widowControl/>";
  if (!/<w:docDefaults>/.test(xml)) {
    return xml.replace(/(<w:styles\b[^>]*>)/, `$1<w:docDefaults><w:pPrDefault><w:pPr>${defaults}<w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`);
  }
  if (!/<w:pPrDefault\b/.test(xml)) {
    return xml.replace(/<\/w:docDefaults>/, `<w:pPrDefault><w:pPr>${defaults}<w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`);
  }
  return xml.replace(/<w:pPrDefault\b[^>]*>([\s\S]*?)<\/w:pPrDefault>/, (whole, body: string) => {
    let pPr = /<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>|<w:pPr\s*\/>/.exec(body)?.[1] ?? "";
    if (!/<w:widowControl\b/.test(pPr)) pPr = `${defaults}${pPr}`;
    else pPr = pPr.replace(/<w:widowControl\b[^>]*\/>/, defaults);
    if (!/<w:spacing\b/.test(pPr)) pPr += '<w:spacing w:after="160" w:line="264" w:lineRule="auto"/>';
    else if (!/<w:spacing\b[^>]*w:after=/.test(pPr)) pPr = pPr.replace(/<w:spacing\b/, '<w:spacing w:after="160"');
    return `<w:pPrDefault><w:pPr>${pPr}</w:pPr></w:pPrDefault>`;
  });
}

/**
 * A Word file in the Learning Material style. Anything else, a file that will
 * not open or one already in the style comes back as it was, with `changed`
 * false, so the caller can always store what it is given.
 */
export async function toLearningMaterial(bytes: Uint8Array, filename: string, look: Look, line: string, footerText: string): Promise<StyleResult> {
  const untouched = (reason: string): StyleResult => ({ bytes, changed: false, reason });
  if (!/\.docx$/i.test(filename)) return untouched("not a Word document");
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return untouched("does not open");
  }
  const documentFile = zip.file("word/document.xml");
  const relsFile = zip.file("word/_rels/document.xml.rels");
  const typesFile = zip.file("[Content_Types].xml");
  if (!documentFile || !relsFile || !typesFile) return untouched("not a Word document");
  let rels = await relsFile.async("string");
  if (rels.includes('Id="rIdLmHeader"')) return untouched("already in the style");

  // The parts the old headers and footers were in.
  const old = [...rels.matchAll(/<Relationship\b[^>]*\/>/g)]
    .map((m) => m[0])
    .filter((r) => r.includes(`Type="${HEADER}"`) || r.includes(`Type="${FOOTER}"`));
  // A file whose first page already carries the crest is in the style: the Studio's own documents.
  for (const r of old) {
    const target = /Target="([^"]+)"/.exec(r)?.[1];
    const part = target && r.includes(`Type="${HEADER}"`) ? zip.file(`word/${target.replace(/^\/?word\//, "")}`) : null;
    if (part && (await part.async("string")).includes('name="Crest"')) return untouched("already in the style");
  }
  // The author's own header line, from the default header the first section uses.
  let authorLine = "";
  let document = await documentFile.async("string");
  const firstDefault = /<w:headerReference\b[^>]*w:type="default"[^>]*r:id="([^"]+)"|<w:headerReference\b[^>]*r:id="([^"]+)"[^>]*w:type="default"/.exec(document);
  const targetOf = (id: string) => /Target="([^"]+)"/.exec(old.find((r) => r.includes(`Id="${id}"`)) ?? "")?.[1];
  if (firstDefault) {
    const target = targetOf(firstDefault[1] ?? firstDefault[2]);
    const part = target ? zip.file(`word/${target.replace(/^\/?word\//, "")}`) : null;
    if (part) {
      const xml = await part.async("string");
      if (xml.includes('name="Crest"')) return untouched("already in the style");
      authorLine = headerWords(xml);
    }
  }
  for (const r of old) {
    const target = /Target="([^"]+)"/.exec(r)?.[1];
    if (!target) continue;
    const path = `word/${target.replace(/^\/?word\//, "")}`;
    zip.remove(path);
    zip.remove(path.replace(/^word\/(.*)$/, "word/_rels/$1.rels"));
    rels = rels.replace(r, "");
  }

  // Every section: our references, A4 and its margins; the first a first page of its own.
  let index = 0;
  document = document.replace(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g, (sect) => restyleSection(sect, index++ === 0));
  if (index === 0) document = document.replace(/<\/w:body>/, `${restyleSection("<w:sectPr></w:sectPr>", true)}</w:body>`);
  if (!/xmlns:r=/.test(/<w:document\b[^>]*>/.exec(document)?.[0] ?? "")) {
    document = document.replace(/<w:document\b/, '<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  }

  const landscape = /<w:pgSz\b[^>]*w:orient="landscape"/.test(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/.exec(document)?.[0] ?? "");
  const textWidth = (landscape ? A4.h : A4.w) - 2 * MARGIN;
  const words = authorLine && authorLine.length <= 160 ? authorLine : line;
  const parts = pageFurniture(look, words, footerText, textWidth, true);
  const hasLogo = !!look.logoPng?.length;
  const hasSeal = !!look.sealPng?.length;
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const relsXml = (inner: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`;
  rels = rels.replace("</Relationships>", `${rel("rIdLmHeader", HEADER, "lm-header.xml")}${rel("rIdLmHeaderFirst", HEADER, "lm-header-first.xml")}${rel("rIdLmFooter", FOOTER, "lm-footer.xml")}</Relationships>`);
  zip.file("word/_rels/document.xml.rels", rels);
  zip.file("word/document.xml", document);
  zip.file("word/lm-header.xml", parts.header);
  zip.file("word/lm-header-first.xml", parts.firstHeader);
  zip.file("word/lm-footer.xml", parts.footer);
  if (hasLogo) {
    zip.file("word/media/lm-book.png", look.logoPng!);
    zip.file("word/_rels/lm-header.xml.rels", relsXml(rel("rIdLogo", IMAGE, "media/lm-book.png")));
  }
  if (hasSeal) zip.file("word/media/lm-crest.png", look.sealPng!);
  if (parts.showCrest) zip.file("word/_rels/lm-header-first.xml.rels", relsXml(hasSeal ? rel("rIdCrest", IMAGE, "media/lm-crest.png") : rel("rIdLogo", IMAGE, "media/lm-book.png")));

  let types = await typesFile.async("string");
  types = types.replace(/<Override\b[^>]*PartName="\/word\/(?:header|footer)[^"]*"[^>]*\/>/g, (o) => {
    const part = /PartName="\/([^"]+)"/.exec(o)?.[1];
    return part && !zip.file(part) ? "" : o;
  });
  if (!/<Default\b[^>]*Extension="png"/i.test(types)) types = types.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>');
  types = types.replace(
    "</Types>",
    `<Override PartName="/word/lm-header.xml" ContentType="${HEADER_TYPE}"/><Override PartName="/word/lm-header-first.xml" ContentType="${HEADER_TYPE}"/><Override PartName="/word/lm-footer.xml" ContentType="${FOOTER_TYPE}"/></Types>`,
  );
  zip.file("[Content_Types].xml", types);

  const styles = zip.file("word/styles.xml");
  if (styles) zip.file("word/styles.xml", restyleStyles(await styles.async("string")));

  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes: out, changed: true };
}

/** The header's line for an uploaded file whose author wrote none: its name, as the provider's naming convention made it ("CA 121151 SU3 WB1"). */
export function documentLine(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.[^.]+$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}
