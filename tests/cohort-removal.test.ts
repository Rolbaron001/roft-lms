/**
 * Deleting a cohort, cancelling it, and refusing to delete it.
 *
 * Roland, 2 December 2026: "There needs to be a way to delete a Cohort,
 * particularly while its being planned. If a mistake is made in planning,
 * there must be a way to rectify it, sometimes it might just be better to
 * delete what was done and start over."
 *
 * The rule is the programme's (D79): a record of something that happened
 * blocks it; everything set up while planning goes with it, counted first.
 * Tested by hand on 2 December: a planned cohort with one learner was
 * cancelled, restored and deleted, leaving no member or enrolment behind.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withPhrases } from "./helpers/phrases";

const root = process.cwd();
const source = (path: string) => withPhrases(readFileSync(join(root, path), "utf8"));

const library = source("lib/cohort-removal.ts");
const screen = source("app/cohorts/[id]/remove-cohort.tsx");
const action = source("app/cohorts/[id]/remove-actions.ts");
const view = source("app/cohorts/[id]/cohort-view.tsx");

describe("what stops a cohort being deleted", () => {
  it("counts every record of something that happened", () => {
    for (const record of [
      "attendance marks recorded",
      "classes held in the classroom",
      "lessons done by learners",
      "pieces of work handed in or started",
      "certificates awarded",
      "appeals",
      "moderation reports",
      "LEISA notifications sent to the QCTO",
      "archives of the cohort",
    ]) {
      expect(library, `${record} is not checked`).toContain(`"${record}"`);
    }
  });

  it("checks and deletes in one transaction, and only within the person's reach", () => {
    const remove = library.slice(library.indexOf("export async function deleteCohort"), library.indexOf("export async function cancelCohort"));
    expect(remove).toMatch(/withTenant\(session\.organisationId, async \(tx\) => \{\s*await assertInReach/);
    expect(remove).toMatch(/cohortUsageWithin\(tx, cohortId\)/);
    expect(remove).toMatch(/after: \{ reason: why \}/);
  });
});

describe("what goes with it", () => {
  it("counts the planning before asking, and takes the enrolments it made", () => {
    for (const thing of ["learners on it", "enrolments made for them", "class sessions", "calendar items", "documents filed", "feedback forms", "LEISA drafts"]) {
      expect(library).toContain(`"${thing}"`);
    }
    // Enrolments do not point at the cohort; left behind, its learners could
    // still open the programme.
    expect(library).toMatch(/tx\.delete\(enrolments\)\.where\(inArray\(enrolments\.id, usage\.enrolmentIds\)\)/);
  });

  it("keeps an enrolment another cohort of the learner's still needs", () => {
    expect(library).toMatch(/ne\(cohortMembers\.cohortId, cohort\.id\)/);
    expect(library).toMatch(/!needed\.has\(/);
  });
});

describe("cancelling, where it may not be deleted", () => {
  it("is offered either way, keeps every record, and can be undone", () => {
    expect(library).toMatch(/set\(\{ status: "cancelled"/);
    expect(library).toContain(`action: "cohort.restored"`);
    expect(screen).toMatch(/<CancelForm cohortId=\{cohortId\} onClose=/);
    expect(screen).toMatch(/if \(cancelled\) return <RestoreForm/);
  });
});

describe("the control", () => {
  it("asks for the name to be typed and a reason, and goes to the list afterwards", () => {
    expect(screen).toMatch(/name="confirm"/);
    expect(screen).toMatch(/name="reason"/);
    expect(action).toMatch(/typed !== name/);
    expect(action).toMatch(/redirect\("\/cohorts"\)/);
  });

  it("is on the cohort's overview for someone who manages cohorts", () => {
    expect(view).toMatch(/is\("overview"\) && canManage \? await cohortUsage/);
    expect(view).toContain("<RemoveCohort");
  });
});
