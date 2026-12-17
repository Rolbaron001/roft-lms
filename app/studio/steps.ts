/**
 * Where a studio project stands, as numbered steps with the next one named
 * (Roland, 16 December 2026: "You know by now Heidi gets stuck just looking
 * at a page. You must prompt, use the mascot. Buttons take you quickly to
 * what you need to do"). The same steps on the studio's front page and on the
 * project, so both say the same thing. Imports nothing, so either can use it.
 */

export type StudioStepKey = "documents" | "propose" | "approve" | "build" | "read" | "send" | "import";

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

export function studioSteps(p: {
  id: string;
  hasPlan: boolean;
  unitCount: number;
  approvedAt: Date | null;
  builtCount: number;
  working: boolean;
  ingestJobId: string | null;
  firstDocumentId: string | null;
  /** The qualification the upload created, once it has. */
  qualificationId?: string | null;
}): StudioStep[] {
  const base = `/studio/${p.id}`;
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
      prompt: "Switch on your AI extension at the top of the page, then press Propose the study units. It takes a minute or two.",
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
      done: p.builtCount > 0 && !p.working,
      prompt: p.working
        ? "The programme is being written. You can leave this page; it carries on, and this page shows how far it has got."
        : "Press Build the programme. A full qualification takes a few hours; you can leave the page and come back.",
      href: `${base}#build`,
      button: p.working ? "See how far it is" : "Go to Build",
    },
    {
      key: "read",
      label: "Read and check the documents",
      done: !!p.ingestJobId,
      prompt: "Read the documents one after another with Next. Where one needs changing, write what should change under it and it is written again.",
      href: p.firstDocumentId ? `${base}/read/${p.firstDocumentId}` : `${base}#documents`,
      button: "Start reading",
    },
    // Uploading starts in the LMS, under New qualification (Roland, 17 December 2026).
    {
      key: "send",
      label: "Start the upload under New qualification",
      done: !!p.ingestJobId,
      prompt: "The programme is waiting under Qualifications, New qualification. Choose it there and press Start the upload: the regulator's documents go in first, then everything built.",
      href: "/qualifications?view=add",
      button: "Go to New qualification",
    },
    {
      key: "import",
      label: "Check the upload and create the qualification",
      done: !!p.qualificationId,
      prompt: "Open the upload, answer anything it asks and create the qualification. It stays in draft until it is signed off.",
      href: p.ingestJobId ? `/imports/${p.ingestJobId}` : "/qualifications?view=add",
      button: "Open the upload",
    },
  ];
}

/** The step to do now: the first not done, except that reading waits for the build. */
export function nextStudioStep(steps: StudioStep[]): StudioStep {
  return steps.find((s) => !s.done) ?? steps[steps.length - 1];
}
