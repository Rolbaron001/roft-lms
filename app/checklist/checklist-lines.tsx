import type { ChecklistLine, ChecklistView } from "@/lib/cohort-checklist";
import type { Translate } from "@/lib/i18n";
import type { DateWriter } from "@/lib/date-format";
import { lineAnchor } from "@/lib/contact-journey-shape";
import { HeaderForm, ProvideForm, RemoveFileForm, ReopenLineForm, ReviewForm } from "./checklist-forms";

/**
 * The checklist itself, as the provider's document lays it out: the
 * employer's details at the top, then each section's documents with what has
 * been provided against them. One component for both sides, because both are
 * looking at the same list: the cohort contact provides their documents here,
 * and staff provide theirs and accept or return what was given.
 */

const TONE: Record<string, string> = {
  outstanding: "bg-amber-50 text-amber-800 border-amber-200",
  returned: "bg-red-50 text-red-800 border-red-200",
  provided: "bg-sky-50 text-sky-800 border-sky-200",
  accepted: "bg-emerald-50 text-emerald-800 border-emerald-200",
  not_applicable: "bg-slate-50 text-slate-600 border-slate-200",
};

export function ChecklistLines({
  view,
  as,
  t,
  day,
}: {
  view: ChecklistView;
  as: "staff" | "contact";
  t: Translate;
  day: DateWriter["day"];
}) {
  const { checklist } = view;
  const cohortId = as === "staff" ? view.cohort.id : undefined;
  const locked = checklist.finalisedAt !== null;
  const header = checklist.header ?? {};

  // Sections in the document's order, each with its lines.
  const sections: { name: string; lines: ChecklistLine[] }[] = [];
  for (const line of view.lines) {
    const last = sections[sections.length - 1];
    if (last && last.name === line.section) last.lines.push(line);
    else sections.push({ name: line.section, lines: [line] });
  }

  return (
    <div className="space-y-6">
      <section id="details" className="scroll-mt-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{t("ckl.header.title")}</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{t(as === "contact" ? "ckl.header.introContact" : "ckl.header.introStaff")}</p>
        <div className="mt-4">
          <HeaderForm
            // Drawn again from what was saved: React clears a form after its action.
            key={checklist.updatedAt.toISOString()}
            cohortId={cohortId}
            checklistId={checklist.id}
            locked={locked}
            values={{
              employerName: header.employerName,
              employerAddress: header.employerAddress,
              projectManaged: header.projectManaged,
              funder: header.funder,
              industryFunded: header.industryFunded,
              qpFunded: header.qpFunded,
              learnership: header.learnership,
              constituentQp: header.constituentQp,
              comments: checklist.contactComments ?? undefined,
            }}
          />
        </div>
      </section>

      <span id="documents" className="block scroll-mt-24" />
      {sections.map((section) => (
        <section key={section.name || "none"} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
          {section.name ? <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{section.name}</h2> : null}
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {section.lines.map((line) => {
              const mine = as === "staff" ? line.providedBy === "provider" : line.providedBy === "contact";
              const canProvide = !locked && line.applies && line.status !== "accepted" && line.status !== "not_applicable" && (mine || as === "staff");
              return (
                // Anchored, so the mascot's button lands on the line itself (D137); for the
                // employer, the provider's own documents are shown quieter than theirs.
                <li
                  key={`${line.itemId}:${line.learnerId ?? ""}`}
                  id={lineAnchor(line)}
                  className={`scroll-mt-24 py-3 ${line.applies && (mine || as === "staff") ? "" : "opacity-60"} ${line.status === "returned" && mine ? "rounded-md bg-red-50/40 px-2" : ""}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">
                      {line.title}
                      {line.learnerName ? <span className="font-normal text-[var(--muted)]">: {line.learnerName}</span> : null}
                    </p>
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${TONE[line.applies ? line.status : "not_applicable"]}`}>
                      {line.applies ? t(`ckl.status.${line.status}`) : t("ckl.status.notLearnership")}
                    </span>
                  </div>
                  {line.purpose ? <p className="mt-1 text-xs text-[var(--muted)]">{line.purpose}</p> : null}
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {t(`ckl.providedBy.${line.providedBy}`)} · {t(`ckl.due.${line.due}`)}
                    {line.awaitsLearnershipAnswer ? ` · ${t("ckl.awaitsLearnership")}` : ""}
                  </p>
                  {line.status === "returned" && line.reviewNote ? (
                    <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t("ckl.returnedNote", { note: line.reviewNote })}</p>
                  ) : null}
                  {line.files.length ? (
                    <ul className="mt-2 space-y-1 text-sm">
                      {line.files.map((file) => (
                        <li key={file.id} className="flex flex-wrap items-center gap-3">
                          <a href={`/checklist/file/${checklist.id}/${file.id}`} className="text-[var(--brand-primary)] hover:underline">
                            {file.filename}
                          </a>
                          {!locked && line.status !== "accepted" ? <RemoveFileForm cohortId={cohortId} checklistId={checklist.id} fileId={file.id} /> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {line.comment ? <p className="mt-1 text-sm">{t("ckl.commentShown", { comment: line.comment })}</p> : null}
                  {line.providedAt ? <p className="mt-1 text-xs text-[var(--muted)]">{t("ckl.providedOn", { date: day(line.providedAt, { short: true }) })}</p> : null}
                  {canProvide ? <ProvideForm cohortId={cohortId} checklistId={checklist.id} itemId={line.itemId} learnerId={line.learnerId} comment={line.comment} /> : null}
                  {as === "staff" && !locked && line.applies && (line.status === "provided" || line.status === "outstanding" || line.status === "returned") ? (
                    <ReviewForm cohortId={view.cohort.id} checklistId={checklist.id} itemId={line.itemId} learnerId={line.learnerId} hasFiles={line.files.length > 0} />
                  ) : null}
                  {as === "staff" && !locked && (line.status === "accepted" || line.status === "not_applicable") ? (
                    <ReopenLineForm cohortId={view.cohort.id} checklistId={checklist.id} itemId={line.itemId} learnerId={line.learnerId} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
