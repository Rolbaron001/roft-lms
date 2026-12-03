import Link from "next/link";
import { AttentionMascot } from "./tenant-illustration";
import { HintText, hintId } from "./hint";
import { guided, pageT } from "@/lib/request";

/**
 * Where you are in a sequence, and what to press next.
 *
 * Roland, 19 September, twice - the second time because the first answer
 * missed the point: "The screen doesn't show where you are in the process,
 * neither does it guide you through the steps. Please add a progress map, add
 * a finger or a mascot to point where to go and what to do next."
 *
 * What he had been given was prose. "Upload your alignment document ... under
 * the documents below. You can also build them by hand here." Three pointers -
 * below, under, here - and not one of them a link. On a page running to
 * fifteen modules and five hundred curriculum lines, "below" is not a
 * direction, and one of the three pointed at a screen that does not exist.
 *
 * So: a map that shows the whole sequence at once with the current position
 * marked, and a pointer that sits beside the actual control rather than
 * describing where it might be. The two halves matter separately - the map
 * answers "how far have I got", the pointer answers "what do I press".
 */

export type Step = {
  title: string;
  /** Finished, from the data rather than from a flag. */
  done: boolean;
  /** What is true now, in figures where there are any. */
  state: string;
  /** Where the control for this step lives on the page. */
  href: string;
  /** What pressing it does, as an instruction. */
  action: string;
  /** Where it goes and what happens there, shown on hover and focus (D70). */
  hint?: string;
};

/**
 * The map. Every step visible at once, with the current one marked.
 *
 * A list of what is outstanding is not a map: it hides what is behind you, so
 * it cannot answer "how far have I got" - which is the question somebody has
 * after pressing Create and landing on a full screen.
 */
export async function ProgressMap({ steps }: { steps: Step[] }) {
  const t = await pageT();
  // With guidance off (D77) the map stays, as the record of what is done;
  // the hints and the mascot's pointer go.
  const guide = await guided();
  const next = steps.find((step) => !step.done) ?? null;
  const done = steps.filter((step) => step.done).length;

  return (
    <nav
      aria-label={t("progress.label")}
      className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <p className="text-sm font-semibold">{t("progress.done", { done, total: steps.length })}</p>

      {/* Two rows of four once there are more than five steps: a
          qualification's map runs to eight since its people, cohort and
          learners were added (17 November 2026), and in one row the last ran
          off the card. */}
      <ol className={`mt-3 flex flex-col gap-2 ${steps.length > 5 ? "sm:grid sm:grid-cols-4" : "sm:flex-row sm:items-stretch"}`}>
        {steps.map((step, index) => {
          const current = step === next;

          return (
            <li key={step.title} className="flex flex-1 items-center gap-2">
              {/* Each box opens its own area (Roland, 19 November 2026), done or
                  not, and says where on hover and focus (D70). */}
              <div className="group relative flex flex-1 self-stretch">
              <Link
                href={step.href}
                aria-current={current ? "step" : undefined}
                aria-describedby={guide && step.hint ? hintId("step", index) : undefined}
                className={`flex-1 self-stretch rounded-md border px-3 py-2 transition hover:border-[var(--brand-primary)] hover:shadow-sm ${
                  current
                    ? "border-[var(--brand-accent)] bg-[var(--brand-accent)]/10"
                    : step.done
                      ? "border-[var(--success)]/40 bg-[var(--success)]/5"
                      : "border-[var(--border)]"
                }`}
              >
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <span
                    aria-hidden
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                      step.done
                        ? "bg-[var(--success)]/20 text-[var(--success)]"
                        : current
                          ? "bg-[var(--brand-accent)] text-white"
                          : "border border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {step.done ? "✓" : index + 1}
                  </span>
                  {step.title}
                </p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  {step.done ? step.state : current ? t("progress.here") : t("progress.after")}
                </p>
              </Link>
              {guide && step.hint ? <HintText id={hintId("step", index)} text={step.hint} align={index % 4 === 3 ? "right" : "left"} /> : null}
              </div>

              {/* The way the eye travels, on a wide screen only: stacked on a
                  phone the arrows would point sideways at nothing. */}
              {index < steps.length - 1 && !(steps.length > 5 && index % 4 === 3) ? (
                <span aria-hidden className="hidden text-[var(--muted)] sm:block">
                  →
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      {next && guide ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3">
          <AttentionMascot height={56} />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium">{t("progress.next", { title: next.title.toLowerCase() })}</span>{" "}
            <span className="text-[var(--muted)]">{next.state}</span>
            {/* In words as well, for phones and tablets, which have no hover (D70). */}
            {next.hint ? <span className="mt-0.5 block text-xs text-[var(--muted)]">{next.hint}</span> : null}
          </p>
          {/*
            A button rather than a sentence with an underline in it. This is
            the one thing to press, and it goes to the control itself - not to
            a heading above a section that then has to be searched.
          */}
          <Link
            href={next.href}
            className="rounded-md px-3 py-1.5 text-sm font-medium text-white"
            style={{ background: "var(--brand-primary)" }}
          >
            {next.action} →
          </Link>
        </div>
      ) : null}
    </nav>
  );
}

/**
 * The guide on every programme page other than its Overview (job sheet D66,
 * 1 December 2026): how far along it is, the one next thing to do with what
 * it means, and the button for it. Heidi and Roland found the mascot's
 * guidance stopped at the Overview, so on any other page there was nothing
 * saying what to do next. One quiet line, so it guides without crowding.
 */
export async function NextStepGuide({ steps, overviewHref, herePath }: { steps: Step[]; overviewHref: string; herePath?: string }) {
  const t = await pageT();
  const next = steps.find((step) => !step.done) ?? null;
  if (!next || !(await guided())) return null;
  // No button to the page already open, unless it points at a control on it
  // ("I have checked it", "Make it live"): then the button goes to the control
  // (Roland, 3 December 2026: the mascot pointed at nothing to press).
  const isHere = Boolean(herePath) && next.href.split("?")[0] === herePath;
  const done = steps.filter((step) => step.done).length;
  return (
    <aside aria-label={t("progress.label")} className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
      <AttentionMascot height={44} />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{t("progress.next", { title: next.title.toLowerCase() })}</span>{" "}
        <span className="text-[var(--muted)]">{next.state}</span>
        {next.hint ? <span className="mt-0.5 block text-xs text-[var(--muted)]">{next.hint}</span> : null}
      </p>
      <Link href={overviewHref} className="text-xs text-[var(--muted)] underline-offset-2 hover:underline">
        {t("progress.guide", { done, total: steps.length })}
      </Link>
      {isHere ? null : (
        <Link href={next.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: "var(--brand-primary)" }}>
          {next.action} →
        </Link>
      )}
    </aside>
  );
}

/**
 * The pointer, placed beside the control it refers to.
 *
 * The map says what is next; this says "it is this one". Rendered only for
 * the step that is current, so at most one of these is on the page and it is
 * never pointing at something already done.
 *
 * The mascot is the tenant's own picture where they have set one, and nothing
 * at all where they have not - the words and the arrow carry the meaning
 * either way. See components/tenant-illustration.tsx.
 */
export async function PointHere({ children }: { children: React.ReactNode }) {
  // Off with the other guides (D77).
  if (!(await guided())) return null;
  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-2 rounded-md border-2 px-3 py-2"
      style={{ borderColor: "var(--brand-accent)" }}
    >
      {/* Near the graphic's own height. At forty it was seventeen pixels
          wide - present, and not something anybody's eye would catch, which
          is the entire job. */}
      <AttentionMascot height={64} />
      <span aria-hidden className="motion-safe:animate-bounce text-xl">
        ↓
      </span>
      <p className="text-sm font-medium text-[var(--brand-accent)]">
        {children}
      </p>
    </div>
  );
}
