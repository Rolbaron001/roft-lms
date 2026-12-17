/**
 * A programme's filing system (17 December 2026): documents filed by what
 * they are, in reading order, the same in the studio and the LMS.
 */
import { describe, expect, it } from "vitest";
import { fileTree, folderOf, inOrder } from "@/lib/programme-filing";

const files = [
  "Study Unit 1/CF 118706 SU1 FP2.docx",
  "Study Unit 1/CF 118706 SU1 WB1 AG.docx",
  "Study Unit 1/CF 118706 SU1 WB1.docx",
  "Study Unit 1/CF 118706 SU1 SA1 V1.docx",
  "Study Unit 1/CF 118706 SU1 HO1.docx",
  "Study Unit 1/CF 118706 SU1 FP1.docx",
  "Study Unit 10/CF 118706 SU10 WB30.docx",
  "Study Unit 2/CF 118706 SU2 WB4.docx",
  "CF 118706 Handbook.docx",
  "CF 118706 Study Unit Alignment.docx",
  "CF 118706 Rollout Schedule.xlsx",
].map((path, i) => ({ id: String(i), path }));

describe("the programme's filing system", () => {
  const tree = fileTree([...files, { id: "src", path: "118706 Curriculum.pdf", kind: "source" }]);

  it("puts the programme first, the study units in number order and the regulator's documents last", () => {
    expect(tree.map((f) => f.title)).toEqual(["Programme documents", "Study Unit 1", "Study Unit 2", "Study Unit 10", "Regulator documents"]);
    expect(tree[0].documents.map((d) => d.label)).toEqual(["Study Unit Alignment", "Rollout Schedule (Excel)", "Handbook"]);
  });

  it("files a study unit's documents by what they are, each guide after its paper", () => {
    const unit = tree[1];
    expect(unit.folders.map((f) => f.title)).toEqual(["Workbooks", "Summative assessments", "Handouts", "Facilitation plans"]);
    expect(unit.folders[0].documents.map((d) => [d.label, d.guide])).toEqual([
      ["Workbook 1", false],
      ["Workbook 1: assessor guide", true],
    ]);
    expect(unit.folders[3].documents.map((d) => d.label)).toEqual(["Facilitation plan, lecture 1", "Facilitation plan, lecture 2"]);
  });

  it("reads through in folder order and knows each document's folder", () => {
    const order = inOrder(tree);
    expect(order[0].label).toBe("Study Unit Alignment");
    expect(order.at(-1)?.folder).toBe("Regulator documents");
    expect(folderOf(tree, "1")).toBe("Study Unit 1/Workbooks");
    expect(order.find((d) => d.id === "10")?.readable).toBe(false);
  });

  it("files another provider's document by its study unit and kind when its name says neither", () => {
    const tree = fileTree([
      { id: "w", path: "Formative_Workbook_1_Part1.docx", kind: "workbook", unit: "SU2" },
      { id: "m", path: "Memo.docx", kind: "workbook_memorandum", unit: "SU2" },
      { id: "h", path: "Master_Learner_Handbook.docx", kind: "learner_handbook", unit: null },
    ]);
    expect(folderOf(tree, "w")).toBe("Study Unit 2/Workbooks");
    expect(inOrder(tree).find((d) => d.id === "m")?.guide).toBe(true);
    expect(folderOf(tree, "h")).toBe("Programme documents");
  });

  it("files an LMS document by its name alone, with no folder in its path", () => {
    expect(folderOf(fileTree([{ id: "a", path: "CF 118706 SU3 SA3 V2 AG.docx" }]), "a")).toBe("Study Unit 3/Summative assessments");
  });

  it("keeps moderation reports in their own folder, after the regulator's documents (17 December 2026)", () => {
    const tree = fileTree([
      { id: "r", path: "Internal moderation SU2.pdf", kind: "moderation_report", unit: "SU2" },
      { id: "q", path: "118706 Curriculum.pdf", kind: "source" },
      { id: "w", path: "CF 118706 SU1 WB1.docx" },
    ]);
    expect(folderOf(tree, "r")).toBe("Moderation");
    expect(tree.map((f) => f.title)).toEqual(["Study Unit 1", "Regulator documents", "Moderation"]);
  });
});
