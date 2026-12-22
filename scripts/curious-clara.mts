// Builds "Curious Clara", the Curiosa Foundation style guide (Roland, 18 December
// 2026: Heidi calls it Curious Clara; it guides the look and feel of Curious
// Callum, which is the LMS and the Studio). Written with the studio's own writer, so the
// guide is itself an example of the documents it describes.
// Usage: npx tsx scripts/curious-clara.mts "../../Design/Curious Clara - Style Guide.docx"
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const { writeDocx, p, h1, h2, grid, details, box, inline } = await import("../lib/studio/ooxml");
type Look = import("../lib/studio/ooxml").Look;
type Block = import("../lib/studio/ooxml").Block;
type Para = import("../lib/studio/ooxml").Para;

const out = process.argv[2];
const logoPng = new Uint8Array(await readFile(join(process.cwd(), "public", "curiosa-mark.png")));
const view = new DataView(logoPng.buffer, logoPng.byteOffset);
const look: Look = {
  providerName: "Curiosa Foundation",
  primary: "#0A2B65",
  accent: "#CB876E",
  soft: "#FBF3F2",
  secondary: "#74423F",
  text: "#1C1C1C",
  headingFont: "Montserrat",
  bodyFont: "Open Sans",
  logoPng,
  logoAspect: view.getUint32(16) / view.getUint32(20),
  sealPng: new Uint8Array(await readFile(join(process.cwd(), "public", "curiosa-logo.png"))),
  sealAspect: 1,
  ownerName: "Curiosa Foundation NPC",
};

const COPPER = "CB876E";
const bullet = (text: string): Para => ({ kind: "p", runs: [{ text: "\u2022  ", colour: COPPER, bold: true }, ...inline(text)], indent: 0.63, after: 3 });
const note = (title: string, text: string) => box([`**${title}** ${text}`], look);
const swatch = (hexValue: string) => ({ fill: hexValue.replace("#", ""), blocks: [p("", { after: 0 })] });

const blocks: Block[] = [
  { kind: "logo", widthCm: 4 },
  p("Curious Clara", { style: "Title", align: "center" }),
  p("The Curiosa Foundation style guide for Curious Callum: the LMS and the Studio", { style: "Subtitle", align: "center" }),
  details(
    [
      ["Applies to", "The look and feel of Curious Callum, which is the LMS and the Studio: every screen and every document produced for a learning programme (learner handbooks and theory guides, workbooks, summative assessments, assessor guides, facilitation plans, handouts, roll-out schedules, alignment documents and matrices, workplace sign-offs and portfolio templates)."],
      ["Based on", "Curiosa Foundation NPC Branding and Visual Identity Guidelines, version 1.1 (October 2026), with the Curiosa Foundation Logo Guide (2026). Where they differ, the Logo Guide is followed."],
      ["Version", "1.2, 22 December 2026: the Learning Material style of Heidi's example workbook"],
      ["Prepared by", "ROFT Strategic Workforce Advisory for Curiosa Foundation"],
    ],
    look,
    [24, 76],
  ),
  note("How to read this guide.", "Curious Clara is laid out to her own rules: page, fonts, colours, headings, tables, boxes, header and footer are all as specified below. The Studio builds every programme document this way."),
  { kind: "toc", title: "Contents" },

  h1("1. Purpose and scope"),
  p("A learner moves between Curious Callum on a screen and the handbook, a workbook, an assessment and a handout many times in one study unit. When every screen and every document looks the same, the learner sees one programme, the facilitator finds things in the same place and a QCTO monitor sees a provider in control of its material."),
  p("Curious Clara sets that look: colours, fonts, headings and numbering, tables, boxes, pictures, wording and file names for documents (sections 2 to 15); the same brand on screen (section 16). She does not set what a document contains; that comes from the curriculum, the assessment specification and the programme standards."),
  h2("1.1 Which name appears"),
  p("Screens and programme documents carry the **Curiosa Foundation** look and name. Certificates, Statements of Results, EISA registrations and the enrolment form carry the legal name **Curiosa Academy** until the Foundation is registered as a learning provider."),
  h2("1.2 Regulators' marks"),
  p("No document Curiosa creates carries the QCTO or SAQA logo, or anything that could be mistaken for a document of theirs. Naming the QCTO or SAQA in text is correct and expected. A genuine QCTO document may be included as what it is."),

  h1("2. Page set-up"),
  grid(
    [30, 70],
    ["Setting", "Rule"],
    [
      ["Paper", "A4 (21.0 by 29.7 cm). Not US Letter."],
      ["Orientation", "Portrait. Landscape only for a document that is mostly a wide table: roll-out schedule, alignment matrix, mark sheets."],
      ["Margins", "2.0 cm on all four sides, no gutter."],
      ["Header and footer", "1.0 cm from the edge of the page."],
      ["Columns", "One. No newspaper columns."],
      ["Sections", "One section per document; a landscape page inside a portrait document only where a wide table needs it."],
    ],
    look,
  ),
  note("Existing documents.", "110 of the 127 programme documents in Design were set on US Letter with margins between 1.5 and 2.54 cm (checked 18 December 2026). Change them to A4 and 2.0 cm the next time each is revised; there is no need to reopen a document only for this."),

  h1("3. Colours"),
  p("The colours are taken from the logo. Navy leads; Copper and Brown warm it; Blush is the paper."),
  grid(
    [10, 16, 13, 61],
    ["", "Colour", "HEX", "Use in programme documents"],
    [
      [swatch("#0A2B65"), "Navy", "#0A2B65", "Titles, major section boxes, paragraph headings, table header rows."],
      [swatch("#013F84"), "Royal Blue", "#013F84", "Links and secondary emphasis."],
      [swatch("#CB876E"), "Copper", "#CB876E", "Bullets, callout borders, the header and footer lines, the line under a major heading; sub-headings and subtitles (large bold text only). Never for small text."],
      [swatch("#74423F"), "Brown", "#74423F", "Sub-clause headings, subtitles, structural lines."],
      [swatch("#C08C8C"), "Rose", "#C08C8C", "Quiet labels and dividers, sparingly."],
      [swatch("#FBF3F2"), "Blush", "#FBF3F2", "Callout fills, label columns of tables, a page tint on covers."],
      [swatch("#1C1C1C"), "Charcoal", "#1C1C1C", "All body text."],
      [swatch("#5F6B7A"), "Grey", "#5F6B7A", "Header and footer text, captions."],
      [swatch("#BFC5CE"), "Line grey", "#BFC5CE", "Table borders."],
    ],
    look,
  ),
  h2("3.1 Contrast"),
  bullet("Text on Navy, Royal Blue or Brown is white."),
  bullet("Text on Blush, Rose or white is Charcoal or Navy."),
  bullet("Copper is too light for small white text, so nothing is written on Copper."),
  bullet("Colour never carries meaning alone: a learner printing in black and white must lose nothing."),

  h1("4. Fonts and text"),
  p("Two fonts only, both sans-serif: **Montserrat** for titles and headings, **Open Sans** for everything else. No serif font appears anywhere in a document (Times New Roman, Cambria, Georgia and the like). Both fonts are free from Google Fonts and must be installed on every computer used to write or edit programme documents."),
  grid(
    [26, 30, 12, 32],
    ["Element", "Font", "Size", "Colour and spacing"],
    [
      ["Title (cover)", "Montserrat Bold", "20 pt", "Navy; 6 pt after"],
      ["Subtitle (cover)", "Montserrat", "13 pt", "Brown; 10 pt after"],
      ["Major section heading (1.)", "Montserrat Bold", "14 pt", "Navy with a Copper line under it; 14 pt before, 6 pt after"],
      ["Paragraph heading (1.1)", "Montserrat Bold", "11.5 pt", "Navy; 11 pt before, 4 pt after"],
      ["Sub-clause heading (1.1.1)", "Montserrat Bold", "10.5 pt", "Copper; 8 pt before, 3 pt after"],
      ["Body text", "Open Sans Regular", "10 pt", "Charcoal; line spacing 1.1; 10 pt after, so main paragraphs are a line apart"],
      ["Emphasis", "Open Sans Semi-Bold or Bold", "10 pt", "Charcoal. No underlining except links; no capitals for emphasis."],
      ["Bullets", "Open Sans Regular", "10 pt", "Copper bullet; text indented 0.63 cm"],
      ["Table header row", "Open Sans Bold", "10 pt", "White on Navy"],
      ["Table text", "Open Sans Regular", "10 pt (9 pt in a dense matrix)", "Charcoal; no space after"],
      ["Header and footer", "Open Sans Regular", "8 pt", "Grey"],
      ["Captions", "Open Sans Italic", "9 pt", "Grey"],
    ],
    look,
  ),
  p("Text is aligned left, never justified. Paragraph spacing comes from the style, never from empty lines. No line of a paragraph is left alone at the top or the foot of a page (widow and orphan control on)."),

  h1("5. Headings and numbering"),
  h2("5.1 Cascading decimal numbering"),
  p("Handbooks, theory guides, policies and other formal documents number their headings in three levels: **1.** for a major section, **1.1** for a paragraph heading, **1.1.1** for a sub-clause. A fourth level is not used; a point that needs one becomes a list."),
  h2("5.2 Numbers are typed, not automatic"),
  p("Every heading number, question number and option letter is typed as part of the text. Word's automatic numbering is not used for them. The LMS captures a workbook or an assessment by reading its text; an automatic number is not in the text at all: a paper numbered automatically arrives in the LMS without its question numbers."),
  h2("5.3 The major section heading"),
  p("A major heading is Navy text with a Copper line under it, as in Heidi's example workbook (22 December 2026; it replaced the white heading in a Navy box). The line is the heading paragraph's own bottom border, set in its style. It is never a text box, a shape or a one-cell table drawn around the heading (see section 9)."),
  h2("5.4 Headings stay with their text"),
  p("Every heading keeps with the paragraph after it, so a heading never sits alone at the foot of a page. A major section of a handbook starts on a new page."),
  h2("5.5 Workbooks and assessments"),
  p("These are labelled the way the LMS reads them, so that a paper is captured and linked to the curriculum without anyone going through it by hand:"),
  bullet("Each part headed on its own line: **Activity 1.1:**, **SECTION A:**, **PART A:**, naming the module or topic it covers, for example **Activity 2.1: Multiple Choice Questions (KM0103 & KM0104)**."),
  bullet("Questions numbered **1.**, **2.** (parts **1.1**, **1.2**), each with its marks (for example **[5 Marks]**) and the criteria it assesses (for example **[IAC0301]**)."),
  bullet("Multiple-choice options in capitals on their own lines: **A.**, **B.**, **C.**, **D.**. True-or-false statements end in **[True / False]**."),
  bullet("The assessor guide repeats each question's number and heading and gives the answer, the model answer or the rubric under it."),
  bullet("Each activity starts on a new page (the first of a section follows its section heading)."),
  bullet("A question and its options stay on one page, with a line's space after the last option. A question is never split across two pages."),
  bullet("The learner's declaration has three lines of its own: learner name, learner signature and date."),

  h1("6. Lists"),
  bullet("Bullets are a Copper round bullet, with the text indented 0.63 cm and a hanging indent so that wrapped lines align with the text."),
  bullet("A list item that is a full sentence ends with a full stop; a list of short items has no punctuation."),
  bullet("Steps a person must follow in order are numbered 1, 2, 3, typed into the text."),
  bullet("No more than two levels of list. A deeper list becomes a table."),

  h1("7. Tables"),
  grid(
    [30, 70],
    ["Setting", "Rule"],
    [
      ["Width", "The full width between the margins, fixed layout, so columns do not change when text is typed."],
      ["Cell margins", "0.20 cm on all four sides, set as the document's default, so every table has them, including one added later."],
      ["Cell spacing", "None."],
      ["Borders", "Single line, 0.5 pt, Line grey (#BFC5CE), all round and between all cells."],
      ["Header row", "Navy fill, white bold text; repeated at the top of each page when a table runs on."],
      ["Label column", "Where the first column holds labels (a details table): Blush fill, bold text."],
      ["Row shading", "None. Rows are never shaded alternately."],
      ["Rows across pages", "A row does not break across a page."],
      ["After a table", "One short paragraph, so that two tables never join into one."],
      ["Position", "In the line of text, aligned left. Never a floating table with text around it."],
    ],
    look,
  ),

  h1("8. Boxes and callouts"),
  p("Instructions, notes and tips stand out from the text in a box: a Blush fill with a Copper line down its left side, built as a one-cell table or as the paragraph's own border and shading. The box's first words, in bold, say what it is."),
  note("Note.", "An example of a callout. Use one for learner instructions, assessor instructions, tips and notes; no more than one or two a page."),
  p("Boxes hold text only. A box is never a text box or shape placed over the page."),

  h1("9. Nothing floats"),
  p("Every element of a document sits in the line of text and moves with it. Nothing is placed on the page independently of the text."),
  bullet("**Headings** are paragraphs. Never a text box, a frame, a shape or WordArt."),
  bullet("**The page header** holds the book icon and the document's line in the line of text. The one exception is the crest on the first page: it is held by the first page's header, in the top right corner, with the title wrapping beside it, as in Heidi's example. Because the header holds it, it never moves when the text changes."),
  bullet("**Pictures** are placed in line with text (Word: Layout Options, In Line with Text), on their own line, centred."),
  bullet("**Tables** are in line, never set to have text wrap around them."),
  p("Why: a floating object stays where it was put when the text before it changes, so after any edit it overlaps text or ends up on the wrong page. The LMS reads a document from its text: a heading in a text box is not read as a heading; the document reader shows floating objects out of place on a phone."),

  h1("10. Page header and footer"),
  grid(
    [22, 78],
    ["Part", "Content"],
    [
      ["First page", "The Foundation crest (the full seal), about 3.2 cm, in the top right corner; the title beside it. No book icon and no header line."],
      ["Header, left", "The Curiosa Foundation book icon, 1.26 cm, in line with text."],
      ["Header, right", "The document's line, for example **SAQA ID 118706 | Occupational Certificate: Marketing Coordinator: Workbook 2 (KM-02)**, Open Sans 8 pt, Grey, upright, aligned right on a tab stop."],
      ["Under the header", "A thin Copper line (0.25 pt), then an empty line before the text."],
      ["Above the footer", "An empty line after the text, then a thin Copper line (0.25 pt)."],
      ["Footer, left", "© and the year, then **Curiosa Foundation NPC**, Open Sans 8 pt, Grey."],
      ["Footer, right", "Page n of n, as fields, aligned right on a tab stop."],
    ],
    look,
  ),
  p("This is Heidi's example workbook (CF 118706 SU1 WB2, 22 December 2026), the Learning Material style. A first page never shows two logos (Roland, 19 December 2026): it carries the crest and no book icon. The footer is the same on every page. Certificates, Statements of Results, EISA registrations and the enrolment form name **Curiosa Academy** until the Foundation is registered."),

  h1("11. Logo, pictures and graphics"),
  h2("11.1 The logo"),
  bullet("The book icon in every page header except the first; the crest in the first page's top right corner, or centred on the cover of a handbook or a learner guide, at least 4 cm wide there."),
  bullet("Full colour wherever possible; the white version on Navy. Files from Curiosa-Foundation-Logo/PNG-Large."),
  bullet("Clear space around the logo of at least one tenth of its width."),
  bullet("Never stretched, squashed, rotated, recoloured, outlined, shadowed or retyped."),
  h2("11.2 Pictures"),
  bullet("In line with text, centred, on their own line, no wider than the text."),
  bullet("A caption below where the picture needs one: Open Sans Italic 9 pt, Grey, for example **Figure 3: The recruitment cycle**."),
  bullet("The mascot and the tree, in their Curiosa Foundation colours, from Graphics/Mascot and Graphics/Tree graphic: the mascot to mark a task or a tip, never more than once a page."),

  h1("12. Covers"),
  p("A handbook, theory guide, learner guide, workbook or assessment opens with a cover page, in this order and centred:"),
  bullet("The full seal (a workbook or assessment may use the book icon)."),
  bullet("The title, for example **Workbook 1: Recruitment Planning**, in the Title style."),
  bullet("The qualification or skills programme: number and title, in the Subtitle style."),
  bullet("A details table: study unit, modules covered, version and date. A learner's document adds the learner's name, ID number and signature lines."),
  p("A contents page follows the cover in a document longer than ten pages."),

  h1("13. Language"),
  bullet("British English: organise, colour, programme, enrol, enrolment, centre, judgement, labelled; fill in, not fill out."),
  bullet("No em dashes. A colon, semicolon, comma or full stop instead."),
  bullet("No sentence starts with And or But."),
  bullet("No comma before **and**, whether in a list or joining two clauses. Reword or split the sentence instead."),
  bullet("The learner is addressed as **you**. Instructions are plain, short and in the order they are done."),
  bullet("Dates are written 18 December 2026; times 14:00."),

  h1("14. File names"),
  p("A programme document's file name tells the LMS what it is, which study unit it belongs to and which paper an assessor guide goes with:"),
  grid(
    [44, 56],
    ["File name", "What it is"],
    [
      ["CA 121151 SU1 WB1.docx", "Study unit 1, workbook 1, the learner's copy"],
      ["CA 121151 SU1 WB1 AG.docx", "Its assessor guide (memorandum)"],
      ["CA 121151 SU5 SA5 V2.docx", "Study unit 5, summative assessment 5, version 2"],
      ["CA 121151 SU5 SA5 V2 AG.docx", "Its assessor guide"],
      ["CA 121151 - WEM1 SignOff.docx", "Workplace sign-off for study unit 1"],
    ],
    look,
  ),
  p("**CA** is the provider code, followed by the qualification or skills programme number, the study unit, the kind of document and its number. **AG** marks an assessor guide; **V1**, **V2** mark versions of the same paper. A learner's copy never contains the answers."),

  h1("15. Before a document is released"),
  grid(
    [8, 92],
    ["", "Check"],
    [
      ["\u2610", "A4, 2.0 cm margins, portrait unless it is a wide table."],
      ["\u2610", "Montserrat and Open Sans only; no serif font anywhere."],
      ["\u2610", "Headings in the three heading styles, numbered by hand, the major heading Navy with its Copper line."],
      ["\u2610", "Tables full width, cell margins 0.20 cm, no alternate shading, header row repeated."],
      ["\u2610", "Nothing floats: no text boxes, frames, floating pictures or floating tables."],
      ["\u2610", "Crest on the first page; the book icon and the document's line on the others, Copper lines and space between them and the text; footer with © year Curiosa Foundation NPC and Page n of n."],
      ["\u2610", "Each activity on a new page; no question split across pages; three lines in the declaration."],
      ["\u2610", "Questions, options, marks and criteria labelled as section 5.5 says."],
      ["\u2610", "British English, no em dashes, no And or But to start a sentence, no comma before and."],
      ["\u2610", "File named to section 14; the learner's copy holds no answers."],
    ],
    look,
  ),
  note("The LMS helps.", "A Word or PowerPoint file uploaded to the LMS has any serif font replaced with Open Sans (Montserrat for a serif heading font) as it is uploaded. A Word file is also given the header, footer, crest, A4 page and paragraph spacing of this guide; its words and its own headings and tables are left as the author made them. The rest is for the author to get right."),

  h1("16. Screens: Curious Callum"),
  p("Curious Callum is the LMS and the Studio. Its screens use the same colours and fonts as the documents, so a learner moving from a screen to a printed workbook stays in one programme. The fonts are served by the LMS itself: nobody needs them installed to see the screens."),
  grid(
    [26, 74],
    ["Element", "On screen"],
    [
      ["Header bar", "Navy, with the book icon and Curiosa Foundation in white."],
      ["Page background", "Blush."],
      ["Panels and cards", "White on the Blush page, with a thin grey border and slightly rounded corners. No shadows or gradients."],
      ["Headings", "Montserrat, Navy."],
      ["Text", "Open Sans, Charcoal."],
      ["Main action", "One Navy button with white text per screen or step: the next thing to do."],
      ["Other actions", "Outlined buttons or links in Navy."],
      ["Accents", "Copper: progress bars, the selected item, focus rings, small labels. Never for text on white."],
      ["Browser tab", "The book icon."],
      ["Sign-in page", "The full seal."],
      ["Mascot", "The heart mascot, in its Curiosa Foundation colours, beside a guided step and its button to the next action; once on a screen at most."],
    ],
    look,
  ),
  h2("16.1 Layout"),
  bullet("Clean and uncluttered: white space, few colours, nothing gaudy. Heidi's standing request."),
  bullet("Guided: a process is shown as numbered steps with a clear start and end. Each screen says what comes next and offers one button to it."),
  bullet("Everything that is listed or displayed can be opened. Every message about something missing says where to fix it and links there."),
  bullet("Screens work on a phone as well as a computer."),
  h2("16.2 Wording on screen"),
  bullet("The person is addressed as **you**."),
  bullet("Facts and actions only: no opinions, justifications or padding."),
  bullet("The language rules of section 13 apply to every label, message and email."),
  h2("16.3 The Studio"),
  p("The Studio follows section 16 on screen and sections 2 to 15 in every document it writes. Its documents are the reference for how a Curiosa programme document looks."),
];

const bytes = await writeDocx({
  look,
  title: "Curious Clara: Curiosa Foundation Style Guide",
  headerText: "Curious Clara: Style Guide",
  footerText: "© 2026 Curiosa Foundation NPC",
  blocks,
});
await writeFile(out, bytes);
console.log("written", out, bytes.byteLength);
process.exit(0);
