/**
 * The studio's hand-over to the LMS. The study units are approved before the
 * build; the built programme is read, corrected and approved again (the
 * quality sign-off) before it is transferred (Roland, 20 December 2026: "there
 * is supposed to be an approval step between Programme Built and Transfer to
 * the LMS. The transfer is not an automatic step"). It can be recalled until
 * the LMS upload creates the qualification, which takes it back to approval
 * and the build (17 December 2026).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canRecall, handover, handoverStatus, nextStudioStep, readyForCheck, studioSteps, type HandoverFacts } from "@/app/studio/steps";
import { isTransferred, nextAction, statusLabel } from "@/app/studio/status";
import { handEdited, sameUnits } from "@/lib/studio/projects";
import { signedOff } from "@/lib/studio/signoff";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

/** Built, the study units approved, waiting for the quality check. */
const built: HandoverFacts = { status: "built", approvedAt: new Date("2026-12-16"), signedOffAt: null, builtCount: 74, working: false, ingestJobId: null, importStatus: null, qualificationId: null };
/** Approved for the LMS. */
const approved: HandoverFacts = { ...built, signedOffAt: new Date("2026-12-20") };
const steps = (facts: HandoverFacts, extra: { markedCount?: number } = {}) => studioSteps({ ...facts, id: "p", hasPlan: true, unitCount: 6, firstDocumentId: "d1", ...extra });

describe("the studio's steps", () => {
  it("are six: the quality check and its approval come between the build and the LMS", () => {
    expect(steps(built).map((one) => one.key)).toEqual(["documents", "propose", "approve", "build", "check", "lms"]);
  });

  it("never transfer a built programme by themselves: it waits for the quality check", () => {
    expect(readyForCheck(built)).toBe(true);
    expect(handover(built)).toBe("not_yet");
    expect(handoverStatus(handover(built))).toBeNull();
    const next = nextStudioStep(steps(built));
    expect(next).toMatchObject({ key: "check", label: "Check the documents and approve them", href: "/studio/p/read/d1", button: "Start reading" });
    expect(next.prompt).toMatch(/Approve the programme for the LMS/);
  });

  it("do not count a build as finished while the check found pieces still to write", () => {
    const partial = { ...built, stillToWrite: 82 };
    expect(readyForCheck(partial)).toBe(false);
    const next = nextStudioStep(steps(partial));
    expect(next.key).toBe("build");
    expect(next.button).toBe("Go to Continue");
  });

  it("ask for nothing to be pressed while the clock carries it on (23 December 2026)", () => {
    const next = nextStudioStep(steps({ ...built, status: "failed", waiting: true, stillToWrite: 88 }));
    expect(next).toMatchObject({ key: "build", button: "See how far it is" });
    expect(next.prompt).toMatch(/^Nothing to press/);
  });

  it("name the documents still marked for editing before the approval", () => {
    expect(nextStudioStep(steps(built, { markedCount: 2 })).prompt).toMatch(/^2 documents are marked for editing/);
  });

  it("transfer it once the quality check has approved it", () => {
    const list = steps(approved);
    expect(list.every((one) => one.done)).toBe(true);
    expect(nextStudioStep(list)).toMatchObject({ key: "lms", label: "Transferred to the LMS", href: "/qualifications?view=add" });
    expect(handoverStatus(handover(approved))).toBe("The programme has been transferred to the LMS");
  });

  it("count a programme sent before the sign-off existed as signed off", () => {
    expect(signedOff({ signedOffAt: null, ingestJobId: "j" })).toBe(true);
    expect(handover({ ...built, ingestJobId: "j", importStatus: "proposed" })).toBe("uploading");
  });

  it("are not transferred while approval, the build or the sign-off is outstanding", () => {
    expect(handover({ ...approved, approvedAt: null })).toBe("not_yet");
    expect(handover({ ...approved, status: "approved" })).toBe("not_yet");
    expect(handover({ ...approved, status: "failed" })).toBe("not_yet");
    expect(handover({ ...approved, working: true })).toBe("not_yet");
    expect(nextStudioStep(steps({ ...built, approvedAt: null, status: "units" })).key).toBe("approve");
    expect(nextStudioStep(steps({ ...built, status: "approved" })).key).toBe("build");
    expect(nextStudioStep(steps({ ...built, status: "failed" })).key).toBe("build");
  });

  it("follow the LMS upload", () => {
    expect(handover({ ...approved, ingestJobId: "j", importStatus: "proposed" })).toBe("uploading");
    expect(steps({ ...approved, ingestJobId: "j", importStatus: "proposed" })[5].href).toBe("/imports/j");
    expect(handover({ ...approved, ingestJobId: "j", importStatus: "reading" })).toBe("reading");
    expect(handover({ ...approved, ingestJobId: "j", importStatus: "discarded" })).toBe("waiting");
    const created = { ...approved, ingestJobId: "j", importStatus: "committed", qualificationId: "q" };
    expect(handover(created)).toBe("created");
    expect(steps(created)[5]).toMatchObject({ label: "In the LMS as a draft qualification", href: "/qualifications/q/files" });
  });

  it("offer the recall only once approved for the LMS and while the LMS has not made the qualification", () => {
    expect(canRecall(built)).toBe(false);
    expect(canRecall(approved)).toBe(true);
    expect(canRecall({ ...approved, ingestJobId: "j", importStatus: "proposed" })).toBe(true);
    expect(canRecall({ ...approved, ingestJobId: "j", importStatus: "failed" })).toBe(true);
    expect(canRecall({ ...approved, ingestJobId: "j", importStatus: "reading" })).toBe(false);
    expect(canRecall({ ...approved, ingestJobId: "j", importStatus: "committed", qualificationId: "q" })).toBe(false);
    expect(canRecall({ ...approved, approvedAt: null })).toBe(false);
  });

  it("go back to approval and the build after a recall", () => {
    // A recall withdraws both approvals and sets the status back to the study units.
    const recalled = { ...built, status: "units", approvedAt: null, signedOffAt: null };
    const list = steps(recalled);
    expect(list.find((one) => one.key === "approve")?.done).toBe(false);
    expect(list.find((one) => one.key === "build")?.done).toBe(false);
    expect(list.find((one) => one.key === "check")?.done).toBe(false);
    expect(nextStudioStep(list).key).toBe("approve");
    expect(nextStudioStep(steps({ ...recalled, status: "approved", approvedAt: new Date() })).key).toBe("build");
  });

  it("say the same on the studio's front page", () => {
    expect(isTransferred(built)).toBe(false);
    expect(statusLabel(built)).toBe("Built: waiting for the quality check");
    expect(nextAction(built)).toEqual({ label: "Check the documents and approve them", anchor: "#check" });
    expect(isTransferred(approved)).toBe(true);
    expect(statusLabel(approved)).toBe("Transferred to the LMS");
    expect(nextAction(approved).anchor).toBe("#lms");
    expect(nextAction({ ...built, approvedAt: null }).label).toBe("Approve the study units");
    expect(statusLabel({ ...built, stillToWrite: 82 })).toBe("Built in part: 82 pieces still to write");
    // 118706, 20 December: recalled, approved again unchanged, everything written: say so, and that it needs no AI.
    const written = steps({ ...built, status: "approved", builtCount: 144, allWritten: true }).find((s) => s.key === "build")!;
    expect(written.done).toBe(false);
    expect(written.prompt).toContain("Everything is written");
    expect(written.prompt).toContain("uses no AI");
    expect(written.button).toBe("Go to Put the documents together");
    expect(nextAction({ ...built, stillToWrite: 82 }).anchor).toBe("#build");
  });

  it("keep the written documents when the study units come back unchanged, in whatever field order", () => {
    const units = { studyUnits: [{ number: 1, title: "Marketing", primary: ["KM-01", "KM-02"], outcomes: [1] }], qualityPartner: "QCTO" };
    // As the database returns it: the same content, the fields in another order.
    const stored = { qualityPartner: "QCTO", studyUnits: [{ outcomes: [1], primary: ["KM-01", "KM-02"], title: "Marketing", number: 1 }] };
    expect(sameUnits(stored, units)).toBe(true);
    expect(sameUnits(stored, { ...units, studyUnits: [{ ...units.studyUnits[0], primary: ["KM-02", "KM-01"] }] })).toBe(false);
    expect(sameUnits(stored, { ...units, studyUnits: [{ ...units.studyUnits[0], title: "Marketing basics" }] })).toBe(false);
  });

  it("are written in house style", () => {
    for (const facts of [built, approved, { ...approved, ingestJobId: "j", importStatus: "proposed" }]) {
      for (const one of steps(facts, { markedCount: 1 })) expect(`${one.label} ${one.prompt}`).not.toMatch(/—|, and |\. (And|But) /);
    }
  });
});

describe("the server holds the sign-off", () => {
  const projects = read("lib/studio/projects.ts");
  const between = (from: string, to: string) => projects.slice(projects.indexOf(from), projects.indexOf(to, projects.indexOf(from)));

  it("offers the LMS only programmes approved for it", () => {
    expect(between("export async function waitingForLms", "\n}\n")).toMatch(/signedOff\(p\)/);
    expect(between("export async function sendToLms", "\n}\n")).toMatch(/!signedOff\(found\.project\)/);
  });

  it("refuses to propose, build, approve the study units again or change documents once approved for the LMS", () => {
    expect(between("export async function startStudio", "running.set(id")).toMatch(/signedOff\(found\.project\)\) throw new StudioError\(LOCKED\)/);
    expect(between("export async function approveStudyUnits", "const problems")).toMatch(/signedOff\(found\.project\)\) throw new StudioError\(LOCKED\)/);
    expect(between("async function changeable", "\n}\n")).toMatch(/signedOff\(found\.project\)\) throw new StudioError\(LOCKED\)/);
    expect(between("export async function markForEditing", "\n}\n")).toMatch(/await changeable\(/);
    expect(between("export async function takeBackEdited", "\n}\n")).toMatch(/await changeable\(/);
  });

  it("signs off only a complete build with nothing out for editing, and the recall clears it", () => {
    const signOff = between("export async function signOffProgramme", "\n}\n");
    expect(signOff).toMatch(/status !== "built"/);
    expect(signOff).toMatch(/checkAndSave\(/);
    expect(signOff).toMatch(/markedAt/);
    expect(between("export async function recallFromLms", "\n}\n")).toMatch(/signedOffAt: null/);
  });

  it("rewrites everything arranged by study unit when they change, not only after a recall", () => {
    const approve = between("export async function approveStudyUnits", "\n}\n");
    for (const key of ["wb-", "sa-", "hb-front", "fp-", "ho-", "rl-", "fisa-", "mock-eisa"]) expect(approve).toContain(`like '${key}`);
    expect(approve).toMatch(/APPROVED_UNITS/);
  });

  it("counts what is written as the page opens, so the table follows the build (101321)", () => {
    const get = between("export async function getProject", "\n}\n");
    expect(get).toMatch(/writingStatus\(expected/);
    expect(get).toMatch(/select\(\{ key: studioAnswers\.key \}\)/);
    expect(read("app/studio/[id]/page.tsx")).toMatch(/check\.countedAt/);
  });

  it("keeps the build when study units come back unchanged, after a recall too (118706)", () => {
    const approve = between("export async function approveStudyUnits", "\n}\n");
    expect(approve).toMatch(/known && !changed && hasFiles/);
    expect(approve).toMatch(/eq\(studioFiles\.kind, "built"\)/);
  });
});

describe("a document corrected by hand", () => {
  const files = [
    { path: "Study Unit 1/CF 97154 SU1 WB3.docx", kind: "built", editedAt: new Date() },
    { path: "Study Unit 1/CF 97154 SU1 WB3 AG.docx", kind: "built", editedAt: null },
    { path: "Study Unit 2/CF 97154 SA2 V1.docx", kind: "built", editedAt: new Date() },
    { path: "CF 97154 Handbook.docx", kind: "built", editedAt: null },
  ];
  it("is named when it is asked to be written again, since the build keeps corrections", () => {
    expect(handEdited(files, "wb-3")).toEqual(["CF 97154 SU1 WB3.docx"]);
    expect(handEdited(files, "sa-2-v1")).toEqual(["CF 97154 SA2 V1.docx"]);
    expect(handEdited(files, "sa-2-v2")).toEqual([]);
    expect(handEdited(files, "hb-KM-01-01")).toEqual([]);
    expect(handEdited(files, "wb-13")).toEqual([]);
  });
});
