/**
 * The studio's hand-over to the LMS and its recall (Roland, 17 December 2026):
 * once the study units are approved and the programme built, it has been
 * transferred to the LMS; it can be recalled until the LMS upload creates the
 * qualification, which takes it back to approval and the build.
 */
import { describe, expect, it } from "vitest";
import { canRecall, handover, handoverStatus, nextStudioStep, studioSteps, type HandoverFacts } from "@/app/studio/steps";
import { isTransferred, nextAction, statusLabel } from "@/app/studio/status";
import { sameUnits } from "@/lib/studio/projects";

const built: HandoverFacts = { status: "built", approvedAt: new Date("2026-12-16"), builtCount: 74, working: false, ingestJobId: null, importStatus: null, qualificationId: null };
const steps = (facts: HandoverFacts) => studioSteps({ ...facts, id: "p", hasPlan: true, unitCount: 6 });

describe("the studio's steps", () => {
  it("are five, ending with the hand-over to the LMS; reading is not one of them", () => {
    expect(steps(built).map((one) => one.key)).toEqual(["documents", "propose", "approve", "build", "lms"]);
  });

  it("show an approved, built programme as transferred to the LMS", () => {
    const list = steps(built);
    expect(list.every((one) => one.done)).toBe(true);
    const next = nextStudioStep(list);
    expect(next).toMatchObject({ key: "lms", label: "Transferred to the LMS", href: "/qualifications?view=add" });
    expect(handoverStatus(handover(built))).toBe("The programme has been transferred to the LMS");
  });

  it("are not transferred while approval or the build is outstanding", () => {
    expect(handover({ ...built, approvedAt: null })).toBe("not_yet");
    expect(handover({ ...built, status: "approved" })).toBe("not_yet");
    expect(handover({ ...built, status: "failed" })).toBe("not_yet");
    expect(handover({ ...built, working: true })).toBe("not_yet");
    expect(nextStudioStep(steps({ ...built, approvedAt: null, status: "units" })).key).toBe("approve");
    expect(nextStudioStep(steps({ ...built, status: "approved" })).key).toBe("build");
  });

  it("follow the LMS upload", () => {
    expect(handover({ ...built, ingestJobId: "j", importStatus: "proposed" })).toBe("uploading");
    expect(steps({ ...built, ingestJobId: "j", importStatus: "proposed" })[4].href).toBe("/imports/j");
    expect(handover({ ...built, ingestJobId: "j", importStatus: "reading" })).toBe("reading");
    expect(handover({ ...built, ingestJobId: "j", importStatus: "discarded" })).toBe("waiting");
    const created = { ...built, ingestJobId: "j", importStatus: "committed", qualificationId: "q" };
    expect(handover(created)).toBe("created");
    expect(steps(created)[4]).toMatchObject({ label: "In the LMS as a draft qualification", href: "/qualifications/q/files" });
  });

  it("offer the recall only while the LMS has not made the qualification", () => {
    expect(canRecall(built)).toBe(true);
    expect(canRecall({ ...built, ingestJobId: "j", importStatus: "proposed" })).toBe(true);
    expect(canRecall({ ...built, ingestJobId: "j", importStatus: "failed" })).toBe(true);
    expect(canRecall({ ...built, ingestJobId: "j", importStatus: "reading" })).toBe(false);
    expect(canRecall({ ...built, ingestJobId: "j", importStatus: "committed", qualificationId: "q" })).toBe(false);
    expect(canRecall({ ...built, approvedAt: null })).toBe(false);
  });

  it("go back to approval and the build after a recall", () => {
    // A recall withdraws the approval and sets the status back to the study units.
    const recalled = { ...built, status: "units", approvedAt: null };
    const list = steps(recalled);
    expect(list.find((one) => one.key === "approve")?.done).toBe(false);
    expect(list.find((one) => one.key === "build")?.done).toBe(false);
    expect(nextStudioStep(list).key).toBe("approve");
    // Approved again, it waits for the build rather than counting the old documents.
    expect(nextStudioStep(steps({ ...recalled, status: "approved", approvedAt: new Date() })).key).toBe("build");
  });

  it("say the same on the studio's front page", () => {
    expect(isTransferred(built)).toBe(true);
    expect(statusLabel(built)).toBe("Transferred to the LMS");
    expect(statusLabel({ status: "built", approvedAt: null })).toBe("Built");
    expect(nextAction("built", true, true).anchor).toBe("#lms");
    expect(nextAction("built", false, false).label).toBe("Approve the study units");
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
    for (const one of steps({ ...built, ingestJobId: "j", importStatus: "proposed" })) {
      expect(`${one.label} ${one.prompt}`).not.toMatch(/—|, and |\. (And|But) /);
    }
  });
});
