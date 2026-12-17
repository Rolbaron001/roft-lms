import Link from "next/link";
import { notFound } from "next/navigation";
import { pageT, requirePermission, requireTenant } from "@/lib/request";
import { inOrder, type FilingFolder } from "@/lib/programme-filing";
import { programmeFiles } from "@/lib/programme-files";
import { AppShell } from "@/components/app-shell";
import { PageReader } from "@/components/page-reader";
import { HoldingFolder, MarkForEditing } from "@/components/holding-folder";

/**
 * A programme's files, read in their folders (D138, Roland, 17 December
 * 2026): the same filing system the programme studio uses, on the programme
 * itself once it is in the LMS. The folders on the left, opened where you
 * are; the document across the rest of the screen; a tick to mark it for
 * editing, and the holding folder to take the marked ones away and back.
 */
export default async function ProgrammeFilePage({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  const t = await pageT();
  const found = await programmeFiles(session, id);
  if (!found) notFound();
  const all = inOrder(found.tree);
  const index = all.findIndex((d) => d.id === docId);
  if (index === -1) notFound();
  const current = all[index];
  const previous = all[index - 1];
  const next = all[index + 1];
  const byId = new Map(found.files.map((f) => [f.id, f]));
  const row = byId.get(current.id);
  const marked = all.filter((d) => byId.get(d.id)?.markedAt).map((d) => ({ id: d.id, name: d.name, folder: d.folder }));
  const programme = `${found.saqaId ?? ""} ${found.title}`.trim();
  const src = `/api/programme-documents/${current.id}`;
  const asPdf = Boolean(row?.pdf);
  const readable = asPdf || current.readable;
  const openKeys = new Set(current.folder.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/")));

  const folderView = (folder: FilingFolder, depth: number) => (
    <details key={folder.key} open={openKeys.has(folder.key)} className={depth ? "ml-2" : "mb-1"}>
      <summary className={`flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1 hover:bg-[var(--border)]/40 ${depth ? "text-xs font-semibold text-[var(--muted)]" : "font-semibold"}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0 opacity-60">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
        <span className="truncate">{folder.title}</span>
      </summary>
      <ul className="ml-3 border-l border-[var(--border)]">
        {folder.documents.map((d) => (
          <li key={d.id}>
            <Link
              href={`/qualifications/${id}/files/${d.id}`}
              aria-current={d.id === docId ? "page" : undefined}
              className={`flex items-center gap-1.5 py-1 pl-3 pr-2 ${d.guide ? "pl-6 text-xs" : ""} ${
                d.id === docId ? "-ml-px border-l-2 border-[var(--brand-primary)] font-semibold text-[var(--brand-primary)]" : "text-[var(--muted)] hover:text-[var(--brand-primary)]"
              }`}
            >
              <span className="truncate">{d.guide ? t("files.guide") : d.label}</span>
              {byId.get(d.id)?.markedAt ? <span title={t("files.marked")} className="ml-auto h-2 w-2 shrink-0 rounded-full bg-amber-400" /> : null}
            </Link>
          </li>
        ))}
        {folder.folders.map((f) => (
          <li key={f.key}>{folderView(f, depth + 1)}</li>
        ))}
      </ul>
    </details>
  );

  return (
    <AppShell tenant={tenant} session={session} wide>
      <Link href={`/qualifications/${id}`} className="text-sm text-[var(--muted)] hover:underline">
        ← {found.title}
      </Link>
      <div className="mt-3 grid gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <HoldingFolder endpoint={`/qualifications/${id}/files/holding`} programme={programme} marked={marked} fileBase="/api/programme-documents" />
          <nav aria-label={t("files.title")} className="max-h-[70vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
            <div className="mb-2 truncate px-2 text-xs font-bold uppercase tracking-wide text-[var(--brand-primary)]" title={programme}>
              {programme}
            </div>
            {found.tree.map((folder) => folderView(folder, 0))}
          </nav>
        </div>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary)]">{current.folder.replace("/", " › ")}</div>
              <h1 className="text-xl font-bold">{current.label}</h1>
              <div className="text-xs text-[var(--muted)]">
                {current.name} · {t("files.of", { index: index + 1, total: all.length })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <MarkForEditing key={`${current.id}-${Boolean(row?.markedAt)}`} endpoint={`/qualifications/${id}/files/holding`} fileId={current.id} marked={Boolean(row?.markedAt)} />
              {previous ? (
                <Link href={`/qualifications/${id}/files/${previous.id}`} title={previous.label} className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--border)]/40">
                  ← {t("files.previous")}
                </Link>
              ) : null}
              {next ? (
                <Link href={`/qualifications/${id}/files/${next.id}`} title={next.label} className="rounded-md bg-[var(--brand-primary)] px-3 py-1.5 font-medium text-white hover:opacity-90">
                  {t("files.next", { label: next.label })} →
                </Link>
              ) : null}
            </div>
          </div>
          {readable ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <PageReader key={current.id} src={asPdf ? `${src}?as=pdf` : src} downloadHref={src} kind={asPdf || /\.pdf$/i.test(current.name) ? "pdf" : "word"} />
            </section>
          ) : (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm text-[var(--muted)]">
              {t("files.notShown")}{" "}
              <a href={src} className="font-medium text-[var(--brand-primary)] underline underline-offset-2">
                {t("files.download")}
              </a>
            </p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
