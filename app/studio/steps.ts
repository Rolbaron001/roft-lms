/**
 * Where a studio project stands, as numbered steps with the next one named
 * (Roland, 16 December 2026: "You know by now Heidi gets stuck just looking
 * at a page. You must prompt, use the mascot. Buttons take you quickly to
 * what you need to do"). The same steps on the studio's front page and on the
 * project, so both say the same thing. Imports nothing, so either can use it.
 *
 * Five steps, ending with the hand-over (Roland, 17 December 2026): once the
 * study units are approved and the programme is built it has been transferred
 * to the LMS. Reading the documents is no longer a studio step, since it
 * comes after the approval and the build; the documents are read and
 * corrected in the LMS, under the qualification's Programme files (D138),
 * and the upload and the new qualification happen there under New
 * qualification. Until that upload creates the qualification the programme
 * can be recalled, which takes it back to approving the study units and
 * building again.
 */

export type StudioStepKey = "documents" | "propose" | "approve" | "build" | "lms";

export type StudioStep = {
  key: StudioStepKey;
  label: string;
  done: boolean;
  /** What to do, said to the person, for the step that is next. */
  prompt: string;
  /** Where the button goes. */
  href: string;
  button: string;
};

/** Where the hand-over to the LMS stands. */
export type Handover = "not_yet" | "waiting" | "uploading" | "reading" | "created";

export type HandoverFacts = {
  status: string;
  approvedAt: Date | null;
  builtCount: number;
  working: boolean;
  /** The LMS upload started from it and how that stands. */
  ingestJobId: string | null;
  importStatus: string | null;
  /** The qualification the upload created, once it has. */
  qualificationId?: string | null;
};

/** Approved and built: the programme is the LMS's to upload. */
export function transferred(p: Pick<HandoverFacts, "status" | "approvedAt" | "builtCount" | "working">): boolean {
  return !!p.approvedAt && p.status === "built" && p.builtCount > 0 && !p.working;
}

export function handover(p: HandoverFacts): Handover {
  if (p.qualificationId) return "created";
  if (!transferred(p)) return "not_yet";
  // An upload discarded in the LMS leaves the programme waiting there again.
  if (!p.ingestJobId || p.importStatus === "discarded") return "waiting";
  return p.importStatus === "reading" ? "reading" : "uploading";
}

/** Recall is offered while the LMS has neither made the qualification nor is reading the upload. */
export function canRecall(p: HandoverFacts): boolean {
  const state = handover(p);
  return state === "waiting" || state === "uploading";
}

export function studioSteps(
  p: HandoverFacts & {
    id: string;
    hasPlan: boolean;
    unitCount: number;
  },
): StudioStep[] {
  const base = `/studio/${p.id}`;
  const state = handover(p);
  const lms: Record<Handover, Pick<StudioStep, "prompt" | "href" | "button">> = {
    not_yet: { prompt: "", href: `${base}#lms`, button: "" },
    waiting: {
      prompt:
        "It is waiting under Qualifications, New qualification, where the upload is started and checked and the qualification created in draft. Its documents are read and corrected there. Until the qualification is created you can recall it here to change the study units and build again.",
      href: "/qualifications?view=add",
      button: "Go to New qualification",
    },
    uploading: {
      prompt:
        "The upload has been started under New qualification and is not finished. Open it, answer anything it asks and create the qualification. Until then you can recall the programme here; recalling discards the upload.",
      href: p.ingestJobId ? `/imports/${p.ingestJobId}` : "/qualifications?view=add",
      button: "Open the upload",
    },
    reading: {
      prompt: "The LMS is reading the upload. Open it to see how far it has got; it can be recalled again once the reading is finished.",
      href: p.ingestJobId ? `/imports/${p.ingestJobId}` : "/qualifications?view=add",
      button: "Open the upload",
    },
    created: {
      prompt: "The upload created the qualification in the LMS, in draft until it is signed off. Its documents are read and corrected there, in its Programme files.",
      href: p.qualificationId ? `/qualifications/${p.qualificationId}/files` : "/qualifications",
      button: "Open its programme files",
    },
  };
  return [
    {
      key: "documents",
      label: "Upload the regulator's documents",
      done: true,
      prompt: "",
      href: base,
      button: "",
    },
    {
      key: "propose",
      label: "Have the study units proposed",
      done: p.hasPlan,
      prompt: "Switch on your AI extension at the top of the page, then press Propose the study units. It usually takes 3 to 10 minutes; this page shows the work as it goes.",
      href: `${base}#study-units`,
      button: "Propose the study units",
    },
    {
      key: "approve",
      label: "Approve the study units",
      done: !!p.approvedAt,
      prompt: `Read the ${p.unitCount ? `${p.unitCount} ` : ""}study units: their titles, their modules and the reasoning under Why these modules. If they are right, press Approve these study units; this is the subject-matter sign-off. If not, write what should change and press Propose again.`,
      href: `${base}#study-units`,
      button: "Go to the study units",
    },
    {
      key: "build",
      label: "Build the programme",
      done: p.status === "built" && p.builtCount > 0 && !p.working,
      prompt: p.working
        ? "The programme is being written. You can leave this page; it carries on, and this page shows how far it has got."
        : p.approvedAt && (p.status === "failed" || p.status === "building")
          ? "Press Continue where it stopped. Only what is still missing is written; everything already written is kept and is not paid for again. You can leave the page and come back."
          : p.builtCount > 0
          ? "Press Build again. If the study units changed, the workbooks and summative assessments are written again; the handbook's topics are kept. You can leave the page and come back."
          : "Press Build the programme. A full qualification takes a few hours; you can leave the page and come back.",
      href: `${base}#build`,
      button: p.working ? "See how far it is" : p.approvedAt && (p.status === "failed" || p.status === "building") ? "Go to Continue" : "Go to Build",
    },
    {
      key: "lms",
      label: state === "created" ? "In the LMS as a draft qualification" : "Transferred to the LMS",
      done: state !== "not_yet",
      ...lms[state],
    },
  ];
}

/** The step to do now: the first not done, or the hand-over once everything is. */
export function nextStudioStep(steps: StudioStep[]): StudioStep {
  return steps.find((s) => !s.done) ?? steps[steps.length - 1];
}

/** The status line under the programme's title. */
export function handoverStatus(state: Handover): string | null {
  switch (state) {
    case "waiting":
      return "The programme has been transferred to the LMS";
    case "uploading":
      return "The programme has been transferred to the LMS · upload started";
    case "reading":
      return "The programme has been transferred to the LMS · the upload is being read";
    case "created":
      return "In the LMS as a draft qualification";
    default:
      return null;
  }
}
