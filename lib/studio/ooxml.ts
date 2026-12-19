import JSZip from "jszip";

/**
 * A small Word (.docx) writer for the programme studio.
 *
 * Written directly as OOXML with jszip, which the platform already uses for
 * spreadsheets, rather than through a document library: the studio needs only
 * paragraphs, tables, a header with the provider's logo and a footer with page
 * numbers, and every one of those has to obey the instructional designer's
 * layout rules exactly (cell margins of 0.20 cm all round, no cell spacing, no
 * shading on alternate rows, the provider's own colours and typefaces).
 *
 * Numbering is written into the text ("1.", "A.") rather than left to Word's
 * automatic lists, because the platform captures a paper by reading its text
 * (MANUAL-NOTES section 3.4): an automatic number is not in the text at all.
 *
 * Two rules from Roland, 18 December 2026, for every Curiosa document
 * (Curious Clara, the Curiosa style guide: `Design/Curious Clara - Style Guide.docx`):
 *  - **Nothing floats.** Headings are paragraphs, never text boxes, frames or
 *    shapes; the logo in the page header and any picture in the body sit in
 *    the line of text (`wp:inline`, never `wp:anchor`); tables are never
 *    positioned (`w:tblpPr`). A floating object moves when the text before it
 *    changes, and the reader and the capture of a paper cannot follow it.
 *  - **Table cell margins of 0.20 cm all round, by default.** Set on Word's
 *    default table style as well as the studio's own, so a table somebody adds
 *    in Word afterwards has them too.
 */

export type Look = {
  /** The name shown in footers and on covers, e.g. "Curiosa Foundation". */
  providerName: string;
  /** Six hex digits, with or without #. */
  primary: string;
  accent: string;
  /** A pale tint for label cells. Never used for alternate rows. */
  soft: string;
  /** Sub-clause headings (1.1.1); the accent where a provider has none. */
  secondary?: string;
  /** Body text; a near-black where a provider has none. */
  text?: string;
  headingFont: string;
  bodyFont: string;
  /** PNG bytes of the provider's logo, shown in the header. */
  logoPng?: Uint8Array | null;
  /** Width / height of the logo, to keep its proportions. */
  logoAspect?: number;
  /** PNG bytes of the full seal, for a cover; the logo is used where there is none. */
  sealPng?: Uint8Array | null;
  sealAspect?: number;
};

export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  colour?: string;
  /** Half-points: 20 is 10 pt. */
  size?: number;
  font?: "heading" | "body";
};

export type Para = {
  kind: "p";
  runs: Run[];
  style?: "Title" | "Subtitle" | "Heading1" | "Heading2" | "Heading3" | "Normal" | "Small";
  align?: "left" | "center" | "right" | "both";
  pageBreakBefore?: boolean;
  keepNext?: boolean;
  /** Space after, in points. */
  after?: number;
  indent?: number;
};

export type Cell = {
  blocks: (Para | Table)[];
  fill?: string;
  span?: number;
  /** A thick line down the cell's left side, for a callout. */
  bar?: string;
  /** Text colour default for the cell. */
  header?: boolean;
};

export type Row = { cells: Cell[]; header?: boolean; cantSplit?: boolean };

export type Table = {
  kind: "table";
  /** Relative column widths; scaled to the text width. */
  widths: number[];
  rows: Row[];
};

export type Block = Para | Table | { kind: "pageBreak" } | { kind: "toc"; title: string } | { kind: "logo"; widthCm: number; seal?: boolean };

export type DocumentSpec = {
  look: Look;
  /** Right-hand header text. */
  headerText: string;
  /** Left-hand footer text, e.g. "© 2027 Curiosa Foundation". */
  footerText: string;
  landscape?: boolean;
  blocks: Block[];
  /** Document title, stored in its properties. */
  title: string;
};

const A4 = { w: 11906, h: 16838 };
const MARGIN = 1134; // 2 cm
/** 0.20 cm in twentieths of a point. */
const CELL_MARGIN = 113;

export function hex(colour: string): string {
  return colour.replace(/^#/, "").toUpperCase().slice(0, 6);
}

function esc(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Shorthand for a paragraph of plain text. */
export function p(text: string, opts: Omit<Para, "kind" | "runs"> & { bold?: boolean; italic?: boolean; colour?: string; size?: number } = {}): Para {
  const { bold, italic, colour, size, ...rest } = opts;
  return { kind: "p", runs: inline(text, { bold, italic, colour, size }), ...rest };
}

/**
 * Text with **bold** marked in it becomes runs. Nothing else is interpreted:
 * the content arrives from a model and must not be able to inject markup.
 */
export function inline(text: string, base: Omit<Run, "text"> = {}): Run[] {
  const runs: Run[] = [];
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      runs.push({ ...base, text: part.slice(2, -2), bold: true });
    } else {
      runs.push({ ...base, text: part });
    }
  }
  return runs.length ? runs : [{ ...base, text: "" }];
}

export function h1(text: string, pageBreakBefore = false): Para {
  return { kind: "p", style: "Heading1", runs: [{ text }], pageBreakBefore, keepNext: true };
}
export function h2(text: string): Para {
  return { kind: "p", style: "Heading2", runs: [{ text }], keepNext: true };
}
export function h3(text: string): Para {
  return { kind: "p", style: "Heading3", runs: [{ text }], keepNext: true };
}

/** A table whose first row is a header row in the provider's primary colour. */
export function grid(widths: number[], header: string[] | null, rows: (string | Cell)[][], look: Look): Table {
  const out: Row[] = [];
  if (header) {
    out.push({
      header: true,
      cells: header.map((h) => ({ fill: hex(look.primary), header: true, blocks: [p(h, { bold: true, colour: "FFFFFF", after: 0 })] })),
    });
  }
  for (const r of rows) {
    out.push({
      cantSplit: true,
      cells: r.map((c) => (typeof c === "string" ? { blocks: c.split("\n").map((line) => p(line, { after: 0 })) } : c)),
    });
  }
  return { kind: "table", widths, rows: out };
}

/** A two-column label / value table, labels on the pale tint. */
export function details(pairs: [string, string][], look: Look, widths: [number, number] = [32, 68]): Table {
  return {
    kind: "table",
    widths,
    rows: pairs.map(([k, v]) => ({
      cantSplit: true,
      cells: [
        { fill: hex(look.soft), blocks: [p(k, { bold: true, after: 0 })] },
        { blocks: v.split("\n").map((line) => p(line, { after: 0 })) },
      ],
    })),
  };
}

/** A single shaded box with a line in the accent down its left side, for notes and instructions. */
export function box(lines: string[], look: Look): Table {
  return {
    kind: "table",
    widths: [100],
    rows: [{ cells: [{ fill: hex(look.soft), bar: hex(look.accent), blocks: lines.map((l) => p(l, { after: 2 })) }] }],
  };
}

function runXml(run: Run, look: Look, cellHeader = false): string {
  const props: string[] = [];
  const font = run.font === "heading" ? look.headingFont : null;
  if (font) props.push(`<w:rFonts w:ascii="${esc(font)}" w:hAnsi="${esc(font)}" w:cs="${esc(font)}"/>`);
  if (run.bold) props.push("<w:b/><w:bCs/>");
  if (run.italic) props.push("<w:i/><w:iCs/>");
  const colour = run.colour ?? (cellHeader ? "FFFFFF" : null);
  if (colour) props.push(`<w:color w:val="${hex(colour)}"/>`);
  if (run.size) props.push(`<w:sz w:val="${run.size}"/><w:szCs w:val="${run.size}"/>`);
  const rpr = props.length ? `<w:rPr>${props.join("")}</w:rPr>` : "";
  const lines = run.text.split("\n");
  return lines
    .map((line, i) => `<w:r>${rpr}${i > 0 ? "<w:br/>" : ""}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`)
    .join("");
}

function paraXml(para: Para, look: Look, cellHeader = false): string {
  const props: string[] = [];
  if (para.style && para.style !== "Normal") props.push(`<w:pStyle w:val="${para.style}"/>`);
  if (para.keepNext) props.push("<w:keepNext/>");
  if (para.pageBreakBefore) props.push("<w:pageBreakBefore/>");
  if (para.after !== undefined) props.push(`<w:spacing w:after="${Math.round(para.after * 20)}"/>`);
  if (para.indent) props.push(`<w:ind w:left="${Math.round(para.indent * 567)}"/>`);
  if (para.align) props.push(`<w:jc w:val="${para.align}"/>`);
  const ppr = props.length ? `<w:pPr>${props.join("")}</w:pPr>` : "";
  return `<w:p>${ppr}${para.runs.map((r) => runXml(r, look, cellHeader)).join("")}</w:p>`;
}

function tableXml(table: Table, look: Look, textWidth: number): string {
  const total = table.widths.reduce((a, b) => a + b, 0);
  const cols = table.widths.map((w) => Math.round((w / total) * textWidth));
  const grid = cols.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const rows = table.rows
    .map((row) => {
      let col = 0;
      const cells = row.cells
        .map((cell) => {
          const span = cell.span ?? 1;
          const width = cols.slice(col, col + span).reduce((a, b) => a + b, 0);
          col += span;
          const tcPr = [
            `<w:tcW w:w="${width}" w:type="dxa"/>`,
            span > 1 ? `<w:gridSpan w:val="${span}"/>` : "",
            cell.bar ? `<w:tcBorders><w:left w:val="single" w:sz="24" w:space="0" w:color="${hex(cell.bar)}"/></w:tcBorders>` : "",
            cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(cell.fill)}"/>` : "",
          ].join("");
          const body = cell.blocks.length
            ? cell.blocks.map((b) => (b.kind === "table" ? tableXml(b, look, width - 2 * CELL_MARGIN) + "<w:p/>" : paraXml(b, look, cell.header))).join("")
            : "<w:p/>";
          return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${body}</w:tc>`;
        })
        .join("");
      const trPr = [row.header ? "<w:tblHeader/>" : "", row.cantSplit ? "<w:cantSplit/>" : ""].join("");
      return `<w:tr>${trPr ? `<w:trPr>${trPr}</w:trPr>` : ""}${cells}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="StudioTable"/><w:tblW w:w="${textWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}

function blockXml(block: Block, look: Look, textWidth: number): string {
  switch (block.kind) {
    case "p":
      return paraXml(block, look);
    case "table":
      // A paragraph after every table keeps two tables from fusing into one.
      return tableXml(block, look, textWidth) + `<w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`;
    case "pageBreak":
      return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
    case "toc":
      return (
        paraXml({ kind: "p", style: "Heading1", runs: [{ text: block.title }] }, look) +
        `<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>Right-click here and choose Update Field to show the contents.</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>` +
        `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`
      );
    case "logo":
      if (block.seal && look.sealPng?.length) return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${drawing("rIdSealBody", block.widthCm, look.sealAspect ?? 1, 3)}</w:p>`;
      return look.logoPng ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${drawing("rIdLogoBody", block.widthCm, look.logoAspect ?? 1, 2)}</w:p>` : "";
  }
}

function drawing(rid: string, widthCm: number, aspect: number, id: number): string {
  const cx = Math.round(widthCm * 360000);
  const cy = Math.round(cx / (aspect || 1));
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Logo ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function stylesXml(look: Look): string {
  const body = esc(look.bodyFont);
  const head = esc(look.headingFont);
  const primary = hex(look.primary);
  const secondary = hex(look.secondary ?? look.accent);
  const text = hex(look.text ?? "1F2933");
  const border = `w:val="single" w:sz="4" w:space="0" w:color="BFC5CE"`;
  // The major heading's box is the paragraph's own shading, padded by a border
  // in the same colour: a heading, never a text box or shape (nothing floats).
  const box = `w:val="single" w:sz="4" w:color="${primary}"`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${body}" w:hAnsi="${body}" w:cs="${body}" w:eastAsia="${body}"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:color w:val="${text}"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr><w:rPr><w:rFonts w:ascii="${head}" w:hAnsi="${head}" w:cs="${head}"/><w:b/><w:color w:val="${primary}"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:rFonts w:ascii="${head}" w:hAnsi="${head}" w:cs="${head}"/><w:color w:val="${secondary}"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:pBdr><w:top ${box} w:space="3"/><w:left ${box} w:space="4"/><w:bottom ${box} w:space="3"/><w:right ${box} w:space="4"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${primary}"/><w:ind w:left="113" w:right="113"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="${head}" w:hAnsi="${head}" w:cs="${head}"/><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:ascii="${head}" w:hAnsi="${head}" w:cs="${head}"/><w:b/><w:color w:val="${primary}"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:rFonts w:ascii="${head}" w:hAnsi="${head}" w:cs="${head}"/><w:b/><w:color w:val="${secondary}"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Small"><w:name w:val="Small"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:iCs/><w:sz w:val="17"/><w:szCs w:val="17"/><w:color w:val="5F6B7A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:ind w:left="284"/></w:pPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="${CELL_MARGIN}" w:type="dxa"/><w:left w:w="${CELL_MARGIN}" w:type="dxa"/><w:bottom w:w="${CELL_MARGIN}" w:type="dxa"/><w:right w:w="${CELL_MARGIN}" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="table" w:styleId="StudioTable"><w:name w:val="Studio Table"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:tblPr><w:tblBorders><w:top ${border}/><w:left ${border}/><w:bottom ${border}/><w:right ${border}/><w:insideH ${border}/><w:insideV ${border}/></w:tblBorders><w:tblCellSpacing w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="${CELL_MARGIN}" w:type="dxa"/><w:left w:w="${CELL_MARGIN}" w:type="dxa"/><w:bottom w:w="${CELL_MARGIN}" w:type="dxa"/><w:right w:w="${CELL_MARGIN}" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;
}

/** Builds the .docx. */
export async function writeDocx(spec: DocumentSpec): Promise<Uint8Array> {
  const { look } = spec;
  const page = spec.landscape ? { w: A4.h, h: A4.w } : A4;
  const textWidth = page.w - 2 * MARGIN;
  const hasLogo = !!look.logoPng && look.logoPng.length > 0;

  const body = spec.blocks.map((b) => blockXml(b, look, textWidth)).join("");
  // One logo on the first page (Roland, 19 December 2026): where the cover
  // carries the logo or seal itself, the first page's header leaves its logo out.
  const firstPage: Block[] = [];
  for (const b of spec.blocks) {
    if (b.kind === "pageBreak" || (b.kind === "p" && b.pageBreakBefore && firstPage.length)) break;
    firstPage.push(b);
  }
  const coverLogo = hasLogo && firstPage.some((b) => b.kind === "logo");
  const firstRefs = coverLogo ? `<w:headerReference w:type="first" r:id="rIdHeaderFirst"/><w:footerReference w:type="first" r:id="rIdFooter"/>` : "";
  const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/>${firstRefs}<w:pgSz w:w="${page.w}" w:h="${page.h}"${spec.landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="567" w:footer="567" w:gutter="0"/>${coverLogo ? "<w:titlePg/>" : ""}</w:sectPr>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`;

  const accent = hex(look.accent);
  const tabRight = `<w:tabs><w:tab w:val="right" w:pos="${textWidth}"/></w:tabs>`;
  // Captions, headers and footers: the text face, italic, 9 pt, grey (Foundation guidelines 4.1).
  const headerRun = `<w:r><w:rPr><w:i/><w:iCs/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="5F6B7A"/></w:rPr><w:t xml:space="preserve">${esc(spec.headerText)}</w:t></w:r>`;
  const headerWith = (logo: boolean) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}><w:p><w:pPr>${tabRight}<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="${accent}"/></w:pBdr><w:spacing w:after="0"/></w:pPr>${logo ? drawing("rIdLogo", 2.6, look.logoAspect ?? 1, 1) : ""}<w:r><w:tab/></w:r>${headerRun}</w:p></w:hdr>`;
  const header = headerWith(hasLogo);
  const small = `<w:rPr><w:i/><w:iCs/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="5F6B7A"/></w:rPr>`;
  const field = (code: string) =>
    `<w:r>${small}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${small}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${small}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${small}<w:t>1</w:t></w:r><w:r>${small}<w:fldChar w:fldCharType="end"/></w:r>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}><w:p><w:pPr>${tabRight}<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="BFC5CE"/></w:pBdr></w:pPr><w:r>${small}<w:t xml:space="preserve">${esc(spec.footerText)}</w:t></w:r><w:r>${small}<w:tab/><w:t xml:space="preserve">Page </w:t></w:r>${field("PAGE")}<w:r>${small}<w:t xml:space="preserve"> of </w:t></w:r>${field("NUMPAGES")}</w:p></w:ftr>`;

  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>${coverLogo ? '<Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(spec.title)}</dc:title><dc:creator>${esc(look.providerName)}</dc:creator></cp:coreProperties>`,
  );
  const hasSeal = !!look.sealPng && look.sealPng.length > 0;
  const logoRel =
    `<Relationship Id="rIdLogoBody" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>` +
    (hasSeal ? `<Relationship Id="rIdSealBody" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/seal.png"/>` : "");
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>${coverLogo ? '<Relationship Id="rIdHeaderFirst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>' : ""}<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${hasLogo ? logoRel : ""}</Relationships>`,
  );
  if (hasLogo) {
    zip.file(
      "word/_rels/header1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>`,
    );
    zip.file("word/media/logo.png", look.logoPng!);
    if (hasSeal) zip.file("word/media/seal.png", look.sealPng!);
  }
  const toc = spec.blocks.some((b) => b.kind === "toc");
  zip.file(
    "word/settings.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings ${NS}>${toc ? '<w:updateFields w:val="true"/>' : ""}<w:defaultTabStop w:val="709"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  );
  zip.file("word/styles.xml", stylesXml(look));
  zip.file("word/document.xml", document);
  zip.file("word/header1.xml", header);
  if (coverLogo) zip.file("word/header2.xml", headerWith(false));
  zip.file("word/footer1.xml", footer);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
