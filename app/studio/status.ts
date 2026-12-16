/** What a studio project's status means, in words. */
export const STATUS: Record<string, string> = {
  reading: "Reading",
  units: "Study units to approve",
  approved: "Ready to build",
  building: "Building",
  built: "Built",
  failed: "Stopped",
};

/** The next thing to do with a project in each status, as a button and where it goes. */
export function nextAction(status: string, sent: boolean, approved: boolean): { label: string; anchor: string } {
  if (sent) return { label: "Open the import", anchor: "#send" };
  // Built without approval (a set loaded from elsewhere): the sign-off still comes first.
  if (!approved && status !== "reading") return { label: "Approve the study units", anchor: "#study-units" };
  switch (status) {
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
    default:
      return { label: "Read the documents", anchor: "#documents" };
  }
}
