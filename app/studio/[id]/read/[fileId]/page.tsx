import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, requireTenant } from "@/lib/request";
import { getProject, hasStudio } from "@/lib/studio/projects";
import { AppShell } from "@/components/app-shell";
import { PageReader } from "@/components/page-reader";
import { studioDocuments } from "../../../documents";

/**
 * A built document read on screen, with the rest of the programme beside it
 * (Roland, 16 December 2026: "Look at a document and move to another. Much
 * the same way as a learner is able to browse the workbooks"). The same page
 * reader the learners use draws it as its pages.
 */
export default async function StudioReadPage({ params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  if (!hasStudio(session)) notFound();
  const found = await getProject(session, id);
  if (!found) notFound();
  const groups = studioDocuments(found.files);
  const all = groups.flatMap((g) => g.documents);
  const index = all.findIndex((d) => d.id === fileId);
  if (index === -1) notFound();
  const current = all[index];
  const previous = all[index - 1];
  const next = all[index + 1];
  const unit = groups.find((g) => g.documents.some((d) => d.id === fileId))?.title ?? "";
  const src = `/studio/${id}/file/${current.id}`;

  return (
    <AppShell tenant={tenant} session={session}>
      <Link href={`/studio/${id}#section-2`} className="text-sm text-[var(--muted)] hover:underline">
        ← {found.project.title}
      </Link>
      <div className="mt-3 grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Documents" className="max-h-[80vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm lg:sticky lg:top-4">
          {groups.map((g) => (
            <details key={g.title} open={g.title === unit} className="mb-1">
              <summary className="cursor-pointer select-none rounded-md px-2 py-1.5 font-semibold hover:bg-[var(--border)]/40">{g.title}</summary>
              <ul className="mb-2 ml-2 border-l border-[var(--border)]">
                {g.documents.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/studio/${id}/read/${d.id}`}
                      aria-current={d.id === fileId ? "page" : undefined}
                      className={`block py-1 pl-3 pr-2 ${d.guide ? "text-xs" : ""} ${
                        d.id === fileId ? "-ml-px border-l-2 border-[var(--brand-primary)] font-semibold text-[var(--brand-primary)]" : "text-[var(--muted)] hover:text-[var(--brand-primary)]"
                      }`}
                    >
                      {d.guide ? "Assessor guide" : d.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </nav>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{unit}</div>
              <h1 className="text-xl font-bold">{current.label}</h1>
              <div className="text-xs text-[var(--muted)]">
                {index + 1} of {all.length}
              </div>
            </div>
            <div className="flex gap-2 text-sm">
              {previous ? (
                <Link href={`/studio/${id}/read/${previous.id}`} title={previous.label} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">
                  ← Previous
                </Link>
              ) : null}
              {next ? (
                <Link href={`/studio/${id}/read/${next.id}`} title={next.label} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                  Next: {next.label} →
                </Link>
              ) : null}
            </div>
          </div>
          {current.readable ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <PageReader key={current.id} src={src} downloadHref={src} kind="word" />
            </section>
          ) : (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm text-[var(--muted)]">
              A spreadsheet is not shown on screen. <a href={src} className="font-medium text-[var(--brand-primary)] underline underline-offset-2">Download it</a> to open it in Excel; the Word version of the same schedule is in this list.
            </p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
