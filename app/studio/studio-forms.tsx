"use client";

import { startTransition, useActionState, useState } from "react";
import {
  approveUnitsAction,
  briefAction,
  buildAction,
  checkAction,
  choosePartAction,
  createProjectAction,
  proposeUnitsAction,
  recallAction,
  rewriteAction,
  sendAction,
  signOffAction,
  stopAction,
  type StudioActionState,
} from "./actions";

const input = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
const button = "rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60";
const quiet = "rounded-md border border-[var(--border)] px-4 py-2 text-sm font-semibold disabled:opacity-60";

function Said({ state }: { state: StudioActionState }) {
  if (state.error) return <p role="alert" className="text-sm text-red-700">{state.error}</p>;
  if (state.done) return <p className="text-sm" style={{ color: "var(--success)" }}>{state.done}</p>;
  return null;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint ? <span className="mt-1 block text-xs text-[var(--muted)]">{hint}</span> : null}
    </label>
  );
}

export function NewProjectForm({ prefix }: { prefix: string }) {
  const [state, act, pending] = useActionState(createProjectAction, {});
  return (
    <form action={act} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field label="The regulator's documents" hint="The qualification document, the curriculum document and the assessment specification (EISA), as PDFs; for a part qualification (half-qualification) its own, or its whole qualification's: the Studio then asks which to build. For a skills programme, its Skills Programme Document and its curriculum: it ends in a FISA, not an EISA. A scanned document is read too: switch on your AI extension first.">
          <input type="file" name="documents" multiple required accept=".pdf,.docx" className={input} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field
          label="Guidance for this programme"
          hint="How the Studio should approach this programme and the standards its handbook must draw on: industry bodies, Acts, codes of practice, books. Every document it writes follows this. Optional; up to 6 000 characters."
        >
          <textarea
            name="brief"
            rows={6}
            maxLength={6000}
            placeholder={"Use the curriculum document and the EISA document, with these standards for the handbook:\nMarketing Association of South Africa (MASA) and industry standards for marketing\nPOPIA; PAIA; CPA"}
            className={input}
          />
        </Field>
      </div>
      <Field label="File name prefix" hint="Your naming convention's first part, e.g. CF.">
        <input name="prefix" defaultValue={prefix} className={input} />
      </Field>
      <Field label="First lecture" hint="Any planned date: the roll-out schedule the Studio writes is a template for the programme, and its dates are an example (the induction a week before). Each cohort's own schedule is made in the LMS.">
        <input type="date" name="firstLecture" required className={input} />
      </Field>
      <Field label="Lecture day">
        <select name="weekday" defaultValue="3" className={input}>
          {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => (
            <option key={d} value={i}>{d}</option>
          ))}
        </select>
      </Field>
      <Field label="Lectures a month" hint="On the first of that day in the month, then the second and so on.">
        <input type="number" name="perMonth" min={1} max={5} defaultValue={3} className={input} />
      </Field>
      <Field label="Lecture times" hint="Start, end of a lecture, end of a summative sitting.">
        <span className="flex gap-2">
          <input name="lectureStart" defaultValue="18:30" className={input} aria-label="Lecture start" />
          <input name="lectureEnd" defaultValue="20:30" className={input} aria-label="Lecture end" />
          <input name="summativeEnd" defaultValue="21:30" className={input} aria-label="Summative end" />
        </span>
      </Field>
      <Field label="Induction ends">
        <input name="inductionEnd" defaultValue="19:30" className={input} />
      </Field>
      <Field label="Days for marking and internal moderation" hint="Before summative results, the Statement of Results and the evaluation form go back to learners.">
        <input type="number" name="moderationDays" min={7} max={42} defaultValue={21} className={input} />
      </Field>
      <Field label="Preparation lectures before the EISA or FISA">
        <input type="number" name="eisaPreparation" min={0} max={6} defaultValue={3} className={input} />
      </Field>
      <Field label="Year on the documents">
        <input type="number" name="year" defaultValue={new Date().getFullYear() + 1} className={input} />
      </Field>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
          {pending ? "Reading the documents..." : "Read the documents"}
        </button>
        {pending ? <span className="inline-flex items-center gap-2 text-sm text-[var(--muted)]"><Spinner />A scanned document takes up to two or three minutes.</span> : null}
        <Said state={state} />
      </div>
    </form>
  );
}

/** A small turning circle, for a button that has been pressed and is waiting. */
export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <span aria-hidden className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

/** The documents set out part qualifications: which programme is this? */
export function PartForm({ projectId, whole, parts }: { projectId: string; whole: string; parts: { number: number; title: string; summary: string }[] }) {
  const [state, act, pending] = useActionState(choosePartAction, {});
  const [chosen, setChosen] = useState("");
  const option = "flex items-start gap-3 rounded-lg border border-[var(--border)] bg-white p-3 text-sm";
  return (
    <form
      // Sent by hand: React clears a form once its action answers, and a refusal must keep what was chosen and typed.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => act(data));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <label className={option}>
        <input type="radio" name="programme" value="whole" checked={chosen === "whole"} onChange={() => setChosen("whole")} className="mt-1" />
        <span><span className="font-medium">The whole qualification</span><span className="block text-[var(--muted)]">{whole}</span></span>
      </label>
      {parts.map((p) => (
        <div key={p.number} className={option}>
          <input id={`part-${p.number}`} type="radio" name="programme" value={p.number} checked={chosen === String(p.number)} onChange={() => setChosen(String(p.number))} className="mt-1" />
          <div className="min-w-0 flex-1">
            <label htmlFor={`part-${p.number}`} className="block"><span className="font-medium">Part qualification: {p.title}</span><span className="block text-[var(--muted)]">{p.summary}</span></label>
            {chosen === String(p.number) ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Its own SAQA ID" hint="Not printed in these documents; it differs from the whole qualification's.">
                  <input name={`saqaId-${p.number}`} required inputMode="numeric" pattern="\d{5,6}" className={input} />
                </Field>
                <Field label="Its title as registered">
                  <input name={`title-${p.number}`} defaultValue={p.title} className={input} />
                </Field>
              </div>
            ) : null}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || !chosen} className={`${button} inline-flex items-center gap-2`} style={{ background: "var(--brand-primary)" }}>
          {pending ? <Spinner /> : null}
          {pending ? "Reading its sections..." : "Build this one"}
        </button>
        <Said state={state} />
      </div>
    </form>
  );
}

export function ProposeForm({ projectId, again }: { projectId: string; again: boolean }) {
  const [state, act, pending] = useActionState(proposeUnitsAction, {});
  return (
    <form action={act} className="space-y-2">
      <input type="hidden" name="projectId" value={projectId} />
      {again ? (
        <Field label="What should change" hint="For example: put KM-05 in Study Unit 2; give each practical module its own study unit.">
          <textarea name="note" rows={2} className={input} />
        </Field>
      ) : null}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={`${again ? quiet : button} inline-flex items-center gap-2`} style={again ? undefined : { background: "var(--brand-primary)" }}>
          {pending ? <Spinner /> : null}
          {pending ? "Starting..." : again ? "Propose again" : "Propose the study units"}
        </button>
        <Said state={state} />
      </div>
    </form>
  );
}

export function ApproveForm({ projectId }: { projectId: string }) {
  const [state, act, pending] = useActionState(approveUnitsAction, {});
  return (
    <form action={act} className="flex items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
        Approve these study units
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * The quality sign-off (20 December 2026): the built programme's documents
 * have been read and are right, so it goes to the LMS. Asks once, since only
 * a recall undoes it.
 */
export function SignOffForm({ projectId, documents }: { projectId: string; documents: number }) {
  const [state, act, pending] = useActionState(signOffAction, {});
  return (
    <form
      action={act}
      onSubmit={(event) => {
        if (!window.confirm(`Approve the programme's ${documents} documents for the LMS? It is transferred and waits under New qualification. To change anything afterwards it has to be recalled, which goes back to approving the study units and building again.`)) event.preventDefault();
      }}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className={button} style={{ background: "var(--brand-primary)" }}>
        {pending ? "Approving..." : "Approve the programme for the LMS"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function BuildForm({ projectId, label, quietly = false }: { projectId: string; label: string; quietly?: boolean }) {
  const [state, act, pending] = useActionState(buildAction, {});
  return (
    <form action={act} className="flex items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className={quietly ? quiet : button} style={quietly ? undefined : { background: "var(--brand-primary)" }}>
        {label}
      </button>
      <Said state={state} />
    </form>
  );
}

/** Stops the work now or while it waits; nothing written is lost (23 December 2026). */
export function StopForm({ projectId }: { projectId: string }) {
  const [state, act, pending] = useActionState(stopAction, {});
  return (
    <form action={act} className="flex items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className={quiet}>
        {pending ? "Stopping..." : "Stop"}
      </button>
      <Said state={state} />
    </form>
  );
}

/** The check alone (D148): no AI, so it costs no tokens. Continue runs it too. */
export function CheckForm({ projectId }: { projectId: string }) {
  const [state, act, pending] = useActionState(checkAction, {});
  return (
    <form action={act} className="flex items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--surface-muted,#f5f5f5)]">
        {pending ? "Checking..." : "Check the programme"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function RewriteForm({ projectId, documents }: { projectId: string; documents: { key: string; label: string }[] }) {
  const [state, act, pending] = useActionState(rewriteAction, {});
  return (
    <form action={act} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="projectId" value={projectId} />
      <Field label="Document">
        <select name="key" className={input}>
          {documents.map((d) => (
            <option key={d.key} value={d.key}>{d.label}</option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2">
        <Field label="What should change">
          <textarea name="note" rows={2} required className={input} />
        </Field>
      </div>
      <div className="flex items-center gap-3 sm:col-span-3">
        <button type="submit" disabled={pending} className={quiet}>Write it again</button>
        <Said state={state} />
      </div>
    </form>
  );
}

/**
 * Takes the programme back from the LMS (17 December 2026). Asked once,
 * because an upload already started there is discarded.
 */
/** The programme's guidance, which every document written from now on follows. */
export function BriefForm({ projectId, brief }: { projectId: string; brief: string }) {
  const [state, act, pending] = useActionState(briefAction, {});
  return (
    <details className="max-w-3xl rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-sm" open={!brief}>
      <summary className="cursor-pointer font-medium">Guidance for this programme{brief ? "" : " (none given)"}</summary>
      <form action={act} className="mt-3 space-y-2">
        <input type="hidden" name="projectId" value={projectId} />
        <textarea name="brief" rows={6} maxLength={6000} defaultValue={brief} className={input} placeholder="How the Studio should approach this programme and the standards its handbook must draw on." />
        <p className="text-xs text-[var(--muted)]">Documents written after you save follow it. To bring one already written into line, write it again below.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={quiet}>
            {pending ? "Saving..." : "Save the guidance"}
          </button>
          <Said state={state} />
        </div>
      </form>
    </details>
  );
}

export function RecallForm({ projectId, uploadStarted }: { projectId: string; uploadStarted: boolean }) {
  const [state, act, pending] = useActionState(recallAction, {});
  const warning = uploadStarted
    ? "Recall the programme from the LMS? The upload started under New qualification is discarded. The study units go back to be approved and the programme built again."
    : "Recall the programme from the LMS? It leaves New qualification. The study units go back to be approved and the programme built again.";
  return (
    <form
      action={act}
      onSubmit={(event) => {
        if (!window.confirm(warning)) event.preventDefault();
      }}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <button type="submit" disabled={pending} className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--border)]/40 disabled:opacity-60">
        {pending ? "Recalling..." : "Recall from the LMS"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function SendForm({ projectId, label = "Start the upload", quiet = false }: { projectId: string; label?: string; quiet?: boolean }) {
  const [state, act, pending] = useActionState(sendAction, {});
  return (
    <form action={act} className="flex items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <button
        type="submit"
        disabled={pending}
        className={quiet ? "rounded-md border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--border)]/40 disabled:opacity-60" : button}
        style={quiet ? undefined : { background: "var(--brand-primary)" }}
      >
        {pending ? "Starting..." : label}
      </button>
      <Said state={state} />
    </form>
  );
}
