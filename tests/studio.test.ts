/**
 * The programme studio (job sheet D133), tested against the real 118706
 * Marketing Coordinator documents: what the rules build without a model must
 * match what the instructional designer built by hand, and every document must
 * be one the platform can read back.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import { readProgrammeSources } from "@/lib/studio/sources";
import { buildSchedule, checkStudyUnits, documentPlan, lectureDates, names } from "@/lib/studio/plan";
import { tidy } from "@/lib/studio/tidy";
import { writeDocx, p, grid, type Look } from "@/lib/studio/ooxml";
import { renderWorkbook, renderSummative, options, declaration } from "@/lib/studio/render";
import type { ProgrammeSource, StudyUnitPlan, WorkbookContent, SummativeContent } from "@/lib/studio/model";
import { holidayDates } from "@/lib/public-holidays";
import { navigationCatalogue } from "@/lib/navigation";
import { classifyDocument } from "@/lib/folder-plan";
import { expectedAnswers, handbookGaps } from "@/lib/studio/build";
import { scheduleSheet } from "@/lib/studio/render";
import { checkReadingList } from "@/lib/studio/reading-check";
import type { ReadingListContent } from "@/lib/studio/model";
import { readRollout } from "@/lib/rollout-import";
import { systemPrompt } from "@/lib/studio/prompts";
import { writeXlsx } from "@/lib/xlsx-write";

const fixture = (name: string) => ({ filename: name, bytes: new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name))) });

/** The instructional designer's own study units for 118706 (her alignment document, December 2026). */
const HEIDI: StudyUnitPlan = {
  externalAssessment: "Portfolio of Evidence and a written exam.",
  qualityPartner: "Services SETA",
  studyUnits: [
    { number: 1, title: "Business marketing skills, governance and campaign planning", outcomes: ["1"], primary: ["KM-01", "KM-02", "KM-03", "KM-07"], supporting: [], external: "EISA: Written exam", rationale: "" },
    { number: 2, title: "Marketing business tools, models and digital platforms", outcomes: ["2"], primary: ["KM-04", "KM-08"], supporting: [], external: "EISA: Written exam", rationale: "" },
    { number: 3, title: "Marketing financial administration", outcomes: ["3"], primary: ["KM-05", "PM-05", "WM-05"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 4, title: "Communication strategy implementation", outcomes: ["4"], primary: ["PM-02", "WM-02"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 5, title: "Product and service coordination", outcomes: ["5"], primary: ["PM-01", "WM-01"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
    { number: 6, title: "CRM and cross-functional activation", outcomes: ["6"], primary: ["KM-06", "PM-04", "PM-03", "WM-04", "WM-03"], supporting: [], external: "EISA: PoE and written exam", rationale: "" },
  ],
};

const LOOK: Look = { providerName: "Example Provider", primary: "#0A2B65", accent: "#CB876E", soft: "#FBF3F2", headingFont: "Montserrat", bodyFont: "Open Sans" };

let source: ProgrammeSource;

beforeAll(async () => {
  source = await readProgrammeSources([fixture("118706-curriculum.pdf"), fixture("118706-qualification.pdf"), fixture("118706-eisa.pdf")]);
}, 120_000);

describe("reading the three documents", () => {
  it("finds the qualification, its 18 modules and six exit level outcomes", () => {
    expect(source.saqaId).toBe("118706");
    expect(source.title).toBe("Occupational Certificate: Marketing Coordinator");
    expect(source.modules.map((m) => m.code)).toEqual([
      "KM-01", "KM-02", "KM-03", "KM-04", "KM-05", "KM-06", "KM-07", "KM-08",
      "PM-01", "PM-02", "PM-03", "PM-04", "PM-05",
      "WM-01", "WM-02", "WM-03", "WM-04", "WM-05",
    ]);
    expect(source.exitLevelOutcomes).toHaveLength(6);
  });

  it("mends titles the PDF runs together or cuts at a line break", () => {
    const pm01 = source.modules.find((m) => m.code === "PM-01")!;
    expect(pm01.title).not.toMatch(/\d{6}-\d{3}|PM-02/);
    expect(pm01.title.toLowerCase()).toContain("target market");
    const ps01 = pm01.topics[0];
    expect(ps01.title).not.toMatch(/\band$/);
  });
});

describe("the document plan", () => {
  it("accepts the designer's study units and refuses a module counted twice", () => {
    expect(checkStudyUnits(source, HEIDI)).toEqual([]);
    const twice = { ...HEIDI, studyUnits: HEIDI.studyUnits.map((u) => (u.number === 2 ? { ...u, primary: [...u.primary, "KM-01"] } : u)) };
    expect(checkStudyUnits(source, twice).join(" ")).toContain("KM-01");
  });

  it("gives the 22 workbooks of the designer's own roll-out schedule", () => {
    const docs = documentPlan(source, HEIDI);
    expect(docs.workbooks.map((w) => `WB${w.number} ${w.module}${w.parts > 1 ? ` ${w.part}` : ""}`)).toEqual([
      "WB1 KM-01", "WB2 KM-02", "WB3 KM-03", "WB4 KM-07",
      "WB5 KM-04 1", "WB6 KM-04 2", "WB7 KM-08",
      "WB8 KM-05", "WB9 PM-05 1", "WB10 PM-05 2",
      "WB11 PM-02 1", "WB12 PM-02 2", "WB13 PM-02 3",
      "WB14 PM-01 1", "WB15 PM-01 2", "WB16 PM-01 3",
      "WB17 KM-06", "WB18 PM-04 1", "WB19 PM-04 2", "WB20 PM-03 1", "WB21 PM-03 2", "WB22 PM-03 3",
    ]);
    expect(docs.summatives).toHaveLength(6);
    expect(names.workbook({ provider: "CF", programme: "118706" }, docs.workbooks[4], true)).toBe("CF 118706 SU2 WB5 AG");
    expect(names.summative({ provider: "CF", programme: "118706" }, 1, 2)).toBe("CF 118706 SU1 SA1 V2");
  });
});

describe("the roll-out schedule", () => {
  const rules = {
    induction: "2027-01-13", inductionStart: "18:30", inductionEnd: "19:30", firstLecture: "2027-01-20", weekday: 3, perMonth: 3,
    lectureStart: "18:30", lectureEnd: "20:30", summativeEnd: "21:30", moderationDays: 21, eisaPreparation: 3, holidays: holidayDates("ZA", 2027, 2029),
  };

  it("lectures on the first three Wednesdays, never on a public holiday", () => {
    const gen = lectureDates(rules);
    const dates = Array.from({ length: 12 }, () => gen.next().value as string);
    expect(dates.slice(0, 4)).toEqual(["2027-01-20", "2027-02-03", "2027-02-10", "2027-02-17"]);
    for (const d of dates) expect(new Date(`${d}T12:00:00Z`).getUTCDay()).toBe(3);
    const june = Array.from({ length: 30 }, () => gen.next().value as string);
    expect(june).not.toContain("2027-06-16");
  });

  it("releases summative results only after moderation, with the Statement of Results", () => {
    const schedule = buildSchedule(source, HEIDI, documentPlan(source, HEIDI), rules);
    const sitting = schedule.rows.find((r) => r.kind === "summative" && r.studyUnit === 1)!;
    const feedback = schedule.rows.find((r) => r.assessmentFeedback.includes("Summative Assessment 1"))!;
    const gap = (Date.parse(feedback.date) - Date.parse(sitting.date)) / 86_400_000;
    expect(gap).toBeGreaterThanOrEqual(21);
    expect(feedback.assessmentFeedback).toContain("Statement of Results");
    expect(schedule.rows.some((r) => r.kind === "moderation")).toBe(true);
    expect(schedule.rows.filter((r) => r.kind === "summative")).toHaveLength(6);
  });

  it("counts every piece a build writes, not only workbooks, summatives and handbook parts (19 December 2026)", () => {
    const docs = documentPlan(source, HEIDI);
    const keys = expectedAnswers(source, HEIDI, rules);
    const lectures = buildSchedule(source, HEIDI, docs, rules).rows.filter((r) => r.kind === "lecture" && r.studyUnit && r.lecture && r.topics?.length).length;
    expect(keys).toContain("hb-front");
    expect(keys).toContain("mock-eisa");
    expect(keys.filter((k) => k.startsWith("fp-"))).toHaveLength(lectures);
    expect(keys.filter((k) => k.startsWith("ho-")).length).toBeGreaterThan(0);
    expect(keys.length).toBeGreaterThan(docs.workbooks.length + docs.summatives.length * 2 + lectures);
  });

  it("has one Assessment Feedback column, and the cohort import still reads it", async () => {
    const schedule = buildSchedule(source, HEIDI, documentPlan(source, HEIDI), rules);
    const sheet = scheduleSheet(schedule);
    expect(sheet.rows[0].filter((h) => /feedback/i.test(h))).toEqual(["Assessment Feedback"]);
    const parsed = readRollout(await writeXlsx([sheet]));
    expect(parsed.handouts.get("SU1 WB1")).toBe("2027-01-20");
    // The summative window comes from the Moderation column, not the feedback column beside it.
    const sitting = schedule.rows.find((r) => r.kind === "summative" && r.studyUnit === 1)!;
    expect(parsed.summatives.get(1)).toEqual({ opens: sitting.date, due: sitting.date });
  });
});

describe("house style", () => {
  it("removes dashes, the comma before and, and American spelling", () => {
    expect(tidy("We organize the program — carefully, quickly, and well.")).toBe("We organise the programme, carefully, quickly and well.");
    expect(tidy("Pages 3–5")).toBe("Pages 3 to 5");
  });

  it("never starts a sentence with And or But", () => {
    expect(tidy("The gap is real. And it matters.")).toBe("The gap is real. It matters.");
    expect(tidy("They pay. But not always on time.")).toBe("They pay. However, not always on time.");
    expect(tidy("Bread and butter.")).toBe("Bread and butter.");
  });
});

describe("the documents", () => {
  it("writes a Word file with the provider's look, cell margins of 0.20 cm and no cell spacing", async () => {
    const bytes = await writeDocx({ look: LOOK, title: "T", headerText: "H", footerText: "F", blocks: [p("Hello"), grid([1, 1], ["A", "B"], [["1", "2"]], LOOK)] });
    const zip = await JSZip.loadAsync(bytes);
    const styles = await zip.file("word/styles.xml")!.async("string");
    expect(styles).toContain('w:w="113"');
    expect(styles).toContain('<w:tblCellSpacing w:w="0"');
    expect(styles).toContain("Montserrat");
    expect(await zip.file("word/footer1.xml")!.async("string")).toContain("NUMPAGES");
  });

  it("gives every table 0.20 cm cell margins by default and lets nothing float (Roland, 18 December)", async () => {
    const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 100]);
    const bytes = await writeDocx({
      look: { ...LOOK, logoPng: logo, logoAspect: 2 },
      title: "T",
      headerText: "H",
      footerText: "F",
      blocks: [{ kind: "logo", widthCm: 6 }, p("Hello"), grid([1, 1], ["A", "B"], [["1", "2"]], LOOK)],
    });
    const zip = await JSZip.loadAsync(bytes);
    const styles = await zip.file("word/styles.xml")!.async("string");
    const defaultTable = /w:styleId="TableNormal"[\s\S]*?<\/w:style>/.exec(styles)![0];
    for (const side of ["top", "left", "bottom", "right"]) expect(defaultTable).toContain(`<w:${side} w:w="113" w:type="dxa"/>`);
    for (const part of ["word/document.xml", "word/header1.xml"]) {
      const xml = await zip.file(part)!.async("string");
      expect(xml).toContain("wp:inline");
      for (const floating of ["wp:anchor", "w:framePr", "w:tblpPr", "txbx", "w:pict"]) expect(xml).not.toContain(floating);
    }
  });

  it("labels a workbook and a summative the way the platform captures them", async () => {
    const plan = documentPlan(source, HEIDI);
    const wb = plan.workbooks[0];
    const content: WorkbookContent = {
      focus: "Marketing strategy.",
      activities: [
        { title: "Plan components", type: "mcq", topic: "KM-01-KT01", elements: ["KT0101"], criteria: ["IAC0101"], instructions: "Choose one.", items: [{ prompt: "Which is measurable?", options: ["a", "b", "c", "d"], answer: "B" }] },
        { title: "Statements", type: "true_false", topic: "KM-01-KT01", elements: ["KT0102"], criteria: ["IAC0102"], instructions: "Say true or false.", items: [{ prompt: "Budgets matter.", answer: "True. They do." }] },
        { title: "Creativity", type: "long", topic: "KM-01-KT02", elements: ["KT0201"], criteria: ["IAC0201"], instructions: "Answer.", scenario: "A firm.", items: [{ prompt: "Recommend a plan.", answer: "A plan." }] },
      ],
      rubric: [{ criterion: "IAC0101", description: "d", competent: "c", notYetCompetent: "n" }],
    };
    const ctx = { source, plan: HEIDI, look: LOOK, qualityPartner: "Services SETA", year: 2027 };
    const out = await renderWorkbook(ctx, wb, content);
    const text = (await (await JSZip.loadAsync(out.learner)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(text).toContain("Activity 1.1: Multiple Choice Questions: Plan components (KM-01-KT01)");
    expect(text).toContain("A. a");
    expect(text).toContain("[True / False]");
    expect(text).not.toContain("Marks");

    const sa: SummativeContent = {
      sections: [
        { title: "Multiple choice", type: "mcq", modules: ["KM-01"], instructions: "Choose.", questions: [{ prompt: "Q?", marks: 40, options: ["a", "b", "c", "d"], answer: "A", markingGuide: "1 mark", criteria: ["KM-01 IAC0101"], bloom: "Remember" }] },
        { title: "True or false", type: "true_false", modules: ["KM-01"], instructions: "Say.", questions: [{ prompt: "S.", marks: 30, answer: "False. Because.", markingGuide: "1 + 2", criteria: ["KM-01 IAC0102"], bloom: "Understand" }] },
        { title: "Scenario", type: "long", modules: ["KM-01"], instructions: "Answer.", questions: [{ prompt: "Evaluate.", marks: 30, answer: "Model.", markingGuide: "Points.", criteria: ["KM-01 IAC0201"], bloom: "Evaluate" }] },
      ],
    };
    const s = await renderSummative(ctx, 1, 1, sa);
    const script = (await (await JSZip.loadAsync(s.script)).file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    expect(script).toContain("SECTION A: MULTIPLE CHOICE (KM-01) [40 Marks]");
    expect(script).toContain("[40 Marks]");
    expect(script).toContain("75% (75 / 100)");
  });
});

describe("one logo on the first page (Roland, 19 December 2026)", () => {
  const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 100]);
  const look = { ...LOOK, logoPng: logo, logoAspect: 2 };

  it("leaves the header's logo off a cover that carries the logo itself, and keeps it on every other page", async () => {
    const bytes = await writeDocx({ look, title: "T", headerText: "H", footerText: "F", blocks: [{ kind: "logo", widthCm: 6 }, p("Cover"), { kind: "pageBreak" }, p("Page two")] });
    const zip = await JSZip.loadAsync(bytes);
    const doc = await zip.file("word/document.xml")!.async("string");
    expect(doc).toContain("<w:titlePg/>");
    expect(doc).toContain('w:type="first" r:id="rIdHeaderFirst"');
    expect(await zip.file("word/header2.xml")!.async("string")).not.toContain("wp:inline");
    expect(await zip.file("word/header1.xml")!.async("string")).toContain("wp:inline");
  });

  it("puts the crest in the first page's top corner, and no book icon, where the page has no logo of its own (22 December 2026)", async () => {
    const seal = new Uint8Array([...logo]);
    const zip = await JSZip.loadAsync(await writeDocx({ look: { ...look, sealPng: seal, sealAspect: 1 }, title: "T", headerText: "H", footerText: "F", blocks: [p("A workbook"), { kind: "pageBreak" }, p("Two")] }));
    expect(await zip.file("word/document.xml")!.async("string")).toContain("<w:titlePg/>");
    const first = await zip.file("word/header2.xml")!.async("string");
    expect(first).toContain("wp:anchor");
    expect(first).toContain("<wp:align>right</wp:align>");
    expect(first).not.toContain("wp:inline");
    expect(await zip.file("word/_rels/header2.xml.rels")!.async("string")).toContain("media/seal.png");
  });
});

describe("the Learning Material style (Heidi's example, 22 December 2026)", () => {
  const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 200]);
  const look = { ...LOOK, accent: "#CB876E", logoPng: logo, logoAspect: 1, ownerName: "Curiosa Foundation NPC" };

  it("draws a thin Copper line under the header and over the footer, each with an empty line beside the text", async () => {
    const zip = await JSZip.loadAsync(await writeDocx({ look, title: "T", headerText: "SAQA ID 118706 | Workbook 2", footerText: "© 2027 Curiosa Foundation NPC", blocks: [p("Text")] }));
    const header = await zip.file("word/header1.xml")!.async("string");
    const footer = await zip.file("word/footer1.xml")!.async("string");
    expect(header).toContain('<w:bottom w:val="single" w:sz="2" w:space="4" w:color="CB876E"/>');
    expect(footer).toContain('<w:top w:val="single" w:sz="2" w:space="4" w:color="CB876E"/>');
    expect(header.match(/<w:p>/g)!.length).toBe(2);
    expect(footer.match(/<w:p>/g)!.length).toBe(2);
    expect(footer).toContain("© 2027 Curiosa Foundation NPC");
    expect(footer).toContain("NUMPAGES");
    // The book icon on the left, 1.26 cm, and nothing in italics.
    expect(header).toContain(`cx="${Math.round(1.26 * 360000)}"`);
    expect(header + footer).not.toContain("<w:i/>");
  });

  it("keeps widows and orphans off and spaces paragraphs apart", async () => {
    const zip = await JSZip.loadAsync(await writeDocx({ look, title: "T", headerText: "H", footerText: "F", blocks: [p("Text")] }));
    const styles = await zip.file("word/styles.xml")!.async("string");
    expect(styles).toContain("<w:widowControl/>");
    expect(styles).toMatch(/<w:pPrDefault><w:pPr><w:widowControl\/><w:spacing w:before="0" w:after="200"/);
  });

  it("keeps a question's options together and gives the declaration three lines of its own", () => {
    const opts = options(["One", "Two", "Three"]);
    expect(opts.map((o) => !!o.keepNext)).toEqual([true, true, false]);
    expect(opts[2].after).toBeGreaterThan(opts[0].after!);
    const box = declaration("I declare.", look);
    const text = JSON.stringify(box);
    for (const line of ["Learner name:", "Learner signature:", "Date:"]) expect(text).toContain(line);
  });
});

describe("the programme's guidance reaches every request (Roland, 19 December 2026)", () => {
  it("puts the instructional designer's brief into the system prompt, and nothing when there is none", () => {
    const brief = "Standards for the handbook: Marketing Association of South Africa (MASA); POPIA; PAIA; CPA";
    expect(systemPrompt(source, "Example Provider", brief)).toContain(brief);
    expect(systemPrompt(source, "Example Provider")).not.toContain("<brief>");
  });

  it("no longer asks for a cohort name, which belongs to the LMS", () => {
    const form = readFileSync(join(process.cwd(), "app/studio/studio-forms.tsx"), "utf8");
    expect(form).not.toContain('name="cohortName"');
    expect(form).toContain('name="brief"');
  });

  it("no longer asks for an induction date, which cannot be known while a programme is designed (19 December 2026)", () => {
    const form = readFileSync(join(process.cwd(), "app/studio/studio-forms.tsx"), "utf8");
    expect(form).not.toContain('name="induction"');
    expect(form).toContain('name="firstLecture"');
  });

  it("starts the work from the step's own button and shows it working (19 December 2026)", () => {
    const page = readFileSync(join(process.cwd(), "app/studio/[id]/page.tsx"), "utf8");
    expect(page).toContain("propose: <ProposeForm");
    expect(page).toContain("<Working");
  });
});

describe("a reading list is checked, not trusted", () => {
  const pages: Record<string, { status: number; body: string; type?: string }> = {
    "https://www.gov.za/documents/consumer-protection-act": { status: 200, body: "<title>Consumer Protection Act 68 of 2008</title>" },
    "https://www.gov.za/made-up": { status: 404, body: "Not found" },
    "https://example.org/other": { status: 200, body: "<h1>Something unrelated entirely</h1>" },
  };
  const fakeFetch = async (url: string) => {
    if (url.startsWith("https://openlibrary.org/search.json")) {
      const title = new URL(url).searchParams.get("title") ?? "";
      const docs = /marketing management/i.test(title) ? [{ title: "Marketing Management", author_name: ["Philip Kotler"], first_publish_year: 1967, publisher: ["Prentice Hall"], key: "/works/OL1W" }] : [];
      return new Response(JSON.stringify({ docs }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const page = pages[url];
    return new Response(page?.body ?? "", { status: page?.status ?? 404, headers: { "content-type": page?.type ?? "text/html" } });
  };
  const entry = (over: Partial<ReadingListContent["items"][number]>) => ({ kind: "web" as const, title: "", author: "", publisher: "", year: "", url: "", topics: [], why: "Useful.", ...over });

  it("keeps what opens and matches, and books the catalogue knows; drops the rest with reasons", async () => {
    const { kept, dropped } = await checkReadingList(
      {
        items: [
          entry({ kind: "legislation", title: "Consumer Protection Act 68 of 2008", url: "https://www.gov.za/documents/consumer-protection-act" }),
          entry({ title: "Marketing Standards Handbook", url: "https://www.gov.za/made-up" }),
          entry({ title: "Direct Marketing Code of Conduct", url: "https://example.org/other" }),
          entry({ kind: "book", title: "Marketing Management", author: "Philip Kotler", year: "2099" }),
          entry({ kind: "book", title: "The Invented Guide to Campaigns", author: "Nobody Real" }),
          entry({ kind: "article", title: "An article with no link" }),
        ],
      },
      fakeFetch as typeof fetch,
    );
    expect(kept.map((k) => k.title)).toEqual(["Consumer Protection Act 68 of 2008", "Marketing Management"]);
    // The catalogue's year, not the model's.
    expect(kept[1].year).toBe("1967");
    expect(dropped).toHaveLength(4);
    expect(dropped.join(" ")).toMatch(/answered 404/);
    expect(dropped.join(" ")).toMatch(/not about it/);
    expect(dropped.join(" ")).toMatch(/not found in Open Library/);
  });
});

describe("the handbook teaches what the workbooks practise", () => {
  it("names every element no section teaches", () => {
    const topic = { code: "PM-03-PS02", elements: [{ code: "PA0201" }, { code: "AK0201" }, { code: "AK0202" }] };
    const part = { introduction: "", keyTerms: [], summary: "", sections: [{ heading: "Doing it", elements: ["pa0201", "AK0202 "], paragraphs: ["Text."], bullets: [] }] };
    expect(handbookGaps(topic, part)).toEqual(["PM-03-PS02: element AK0201 is not taught in any section."]);
  });
});

describe("the folder import reads what the studio writes", () => {
  it("files every document the studio names without asking", () => {
    const kind = (path: string) => classifyDocument(path, path.split("/").pop()!, 1000).kind;
    expect(kind("CF 118706 Handbook.docx")).toBe("learner_handbook");
    expect(kind("CF 118706 Learning Programme Matrix.docx")).toBe("learning_programme_guide");
    expect(kind("Programme Documents/118706  EISA Document.pdf")).toBe("assessment_specification");
    expect(kind("CF 118706 Study Unit Alignment.docx")).toBe("alignment_matrix");
    expect(kind("Study Unit 1/CF 118706 SU1 WB1 AG.docx")).toBe("workbook_memorandum");
    expect(kind("Study Unit 1/CF 118706 SU1 SA1 V2 AG.docx")).toBe("summative_memorandum");
    expect(kind("Study Unit 1/CF 118706 SU1 SA1 V2.docx")).toBe("summative_assessment");
    expect(kind("Study Unit 1/CF 118706 SU1 WB1.docx")).toBe("workbook");
    expect(kind("Study Unit 1/CF 118706 SU1 FP3.docx")).toBe("facilitation_plan");
    expect(kind("Study Unit 1/CF 118706 SU1 HO2.docx")).toBe("theory_guide");
    expect(kind("CF 118706 Mock EISA.docx")).toBe("summative_assessment");
    expect(kind("CF 118706 Mock EISA AG.docx")).toBe("summative_memorandum");
    expect(kind("CF 118706 FP Template.docx")).toBe("facilitation_plan");
  });
});

describe("who sees the studio", () => {
  it("is not offered in the menu editor, so no administrator sees it listed", () => {
    expect(navigationCatalogue().some((item) => item.href === "/studio")).toBe(false);
  });
});
