/**
 * Where a studio project stands, as numbered steps with the next one named
 * (Roland, 16 December 2026: "You know by now Heidi gets stuck just looking
 * at a page. You must prompt, use the mascot. Buttons take you quickly to
 * what you need to do"). The same steps on the studio's front page and on the
 * project, so both say the same thing. Imports only the sign-off rule, which
 * imports nothing, so either can use it.
 *
 * Six steps. The study units are approved before the build (the design
 * sign-off); the built programme is read and corrected and then approved
 * again (the quality sign-off) before it is transferred to the LMS (Roland,
 * 20 December 2026: "there is supposed to be an approval step between
 * Programme Built and Transfer to the LMS. The transfer is not an automatic
 * step. A quality checker (in this case Heidi) must check the content").
 * The upload and the new qualification then happen in the LMS, under New
 * qualification. Until that upload creates the qualification the programme
 * can be recalled, which takes it back to approving the study units and
 * building again (17 December 2026).
 */

import { signedOff } from "@/lib/studio/signoff";

export type StudioStepKey = "documents" | "choose" | "propose" | "approve" | "build" | "check" | "lms";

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
  /** The quality sign-off of the built programme. */
  signedOffAt: Date | null;
  builtCount: number;
  working: boolean;
  /** Stopped for now, with the clock set to carry on by itself. */
  waiting?: boolean;
  /** Pieces the last check found still to write; a build is not finished while any are. */
  stillToWrite?: number;
  /** The last check found every piece written: a build would only put the documents together, with no AI. */
  allWritten?: boolean;
  /** The LMS upload started from it and how that stands. */
  ingestJobId: string | null;
  importStatus: string | null;
  /** The qualification the upload created, once it has. */
  qualificationId?: string | null;
};

export { signedOff };

/**
 * Built completely, with nothing running: ready for the quality check. Not
 * while the last check found pieces still to write, which happens when the
 * study units changed after a build (20 December 2026).
 */
export function readyForCheck(p: Pick<HandoverFacts, "status" | "approvedAt" | "builtCount" | "working" | "stillToWrite">): boolean {
  return !!p.approvedAt && p.status === "built" && p.builtCount > 0 && !p.working && !p.stillToWrite;
}

/** Approved, built and signed off: the programme is the LMS's to upload. */
export function transferred(p: Pick<HandoverFacts, "status" | "approvedAt" | "signedOffAt" | "ingestJobId" | "builtCount" | "working">): boolean {
  return !!p.approvedAt && p.status === "built" && p.builtCount > 0 && !p.working && signedOff(p);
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
    /** The first document, where the reading starts. */
    firstDocumentId?: string | null;
    /** Documents ticked for editing and not yet brought back. */
    markedCount?: number;
    /** The documents set out part qualifications, and whether somebody has still to say which to build (D165). */
    hasChoice?: boolean;
    needsChoice?: boolean;
  },
): StudioStep[] {
  const base = `/studio/${p.id}`;
  const state = handover(p);
  // Stopped part-way, or marked built with pieces still to write: either way the button carries on.
  const stopped = !!p.approvedAt && (p.status === "failed" || p.status === "building" || (p.status === "built" && !!p.stillToWrite));
  const lms: Record<Handover, Pick<StudioStep, "prompt" | "href" | "button">> = {
    not_yet: { prompt: "", href: `${base}#lms`, button: "" },
    waiting: {
      prompt:
        "It is waiting under Qualifications, New qualification, where the upload is started and checked and the qualification created in draft. Until the qualification is created you can recall it here to change the study units and build again.",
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
      prompt: "The upload created the qualification in the LMS, in draft until it is signed off there. Its documents are corrected in the LMS now, in its Programme files.",
      href: p.qualificationId ? `/qualifications/${p.qualificationId}/files` : "/qualifications",
      button: "Open its programme files",
    },
  };
  const marked = p.markedCount ?? 0;
  return [
    {
      key: "documents",
      label: "Upload the regulator's documents",
      done: true,
      prompt: "",
      href: base,
      button: "",
    },
    ...(p.hasChoice
      ? [
          {
            key: "choose" as const,
            label: "Say which programme to build",
            done: !p.needsChoice,
            prompt: "These documents cover the whole qualification and its part qualifications. Choose one. A part qualification is built from its own modules and outcomes only.",
            href: base,
            button: "Choose the programme",
          },
        ]
      : []),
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
      prompt: `Read the ${p.unitCount ? `${p.unitCount} ` : ""}study units: their titles, their modules and the reasoning under Why these modules. If they are right, press Approve these study units; this is the design sign-off. If not, write what should change and press Propose again.`,
      href: `${base}#study-units`,
      button: "Go to the study units",
    },
    {
      key: "build",
      label: "Build the programme",
      done: readyForCheck(p),
      prompt: p.working
        ? "The programme is being written. You can leave this page; it carries on, and this page shows how far it has got."
        : p.waiting
          ? "Nothing to press: the Studio carries on by itself at the time on the clock above. Everything already written is kept and is not paid for again."
        : stopped
          ? "Press Continue where it stopped. Only what is still missing is written; everything already written is kept and is not paid for again. You can leave the page and come back."
          : p.allWritten
            ? "Everything is written; the check below shows it. Press Put the documents together: it makes the documents from what is written, uses no AI and takes a few minutes."
          : p.builtCount > 0
            ? "Press Build again. If the study units changed, the workbooks and summative assessments are written again; the handbook's topics are kept. You can leave the page and come back."
            : "Press Build the programme. A full qualification takes a few hours; you can leave the page and come back.",
      href: `${base}#build`,
      button: p.working || p.waiting ? "See how far it is" : stopped ? "Go to Continue" : p.allWritten ? "Go to Put the documents together" : "Go to Build",
    },
    {
      key: "check",
      label: "Check the documents and approve them",
      done: signedOff(p) || !!p.qualificationId,
      prompt: marked
        ? `${marked} ${marked === 1 ? "document is" : "documents are"} marked for editing. Save them out from the holding folder beside any document, correct them and bring them back, or untick them. Then press Approve the programme for the LMS.`
        : "The quality check. Read every document with Next, from the first to the last. Tick Mark for editing on any that needs correcting by hand and bring it back corrected through the holding folder, or have it written again with an instruction under 3. The documents. When every document is right, press Approve the programme for the LMS; only then is it transferred.",
      href: p.firstDocumentId ? `${base}/read/${p.firstDocumentId}` : `${base}#documents`,
      button: "Start reading",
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
