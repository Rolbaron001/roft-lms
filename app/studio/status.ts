import { signedOff } from "@/lib/studio/signoff";

/** What a studio project's status means, in words. */
export const STATUS: Record<string, string> = {
  reading: "Reading",
  units: "Study units to approve",
  approved: "Ready to build",
  building: "Building",
  built: "Built: waiting for the quality check",
  failed: "Stopped",
};

type Facts = { status: string; approvedAt: Date | null; signedOffAt: Date | null; ingestJobId: string | null; stillToWrite?: number; resumeAt?: Date | null };

/** Approved, built and signed off: transferred to the LMS (17 and 20 December 2026). */
export function isTransferred(project: Facts): boolean {
  return project.status === "built" && !!project.approvedAt && signedOff(project);
}

/** The status in words, the hand-over taking the place of "Built". */
export function statusLabel(project: Facts): string {
  if (isTransferred(project)) return "Transferred to the LMS";
  if (project.resumeAt) return "Waiting for the AI's allowance: carries on by itself";
  if (project.status === "built" && project.stillToWrite) return `Built in part: ${project.stillToWrite} pieces still to write`;
  return STATUS[project.status] ?? project.status;
}

/** The next thing to do with a project, as a button and where it goes. */
export function nextAction(project: Facts): { label: string; anchor: string } {
  if (isTransferred(project)) return { label: "See where it stands in the LMS", anchor: "#lms" };
  // Built without approval (a set loaded from elsewhere): the design sign-off still comes first.
  if (!project.approvedAt && project.status !== "reading") return { label: "Approve the study units", anchor: "#study-units" };
  if (project.resumeAt) return { label: "See when it carries on", anchor: "" };
  switch (project.status) {
    case "reading":
      return { label: "Propose the study units", anchor: "#study-units" };
    case "units":
      return { label: "Approve the study units", anchor: "#study-units" };
    case "approved":
      return { label: "Build the programme", anchor: "#build" };
    case "building":
      return { label: "See how far it is", anchor: "#build" };
    case "failed":
      return { label: "Continue the build", anchor: "#build" };
    case "built":
      return project.stillToWrite ? { label: "Continue the build", anchor: "#build" } : { label: "Check the documents and approve them", anchor: "#check" };
    default:
      return { label: "Go to the programme", anchor: "" };
  }
}
