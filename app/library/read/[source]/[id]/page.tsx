import { notFound, redirect } from "next/navigation";
import { pageT, requireSession, requireTenant } from "@/lib/request";
import { libraryEntryMeta, readerKind } from "@/lib/document-library";
import { AppShell } from "@/components/app-shell";
import { PageReader } from "@/components/page-reader";
import { BackLink } from "@/app/documents/[id]/back-link";

/**
 * A library document read on screen, without downloading it first (Roland,
 * 8 December 2026). PDFs and Word documents are drawn as their pages by the
 * same reader programme documents use; a picture is shown as it is. Anything
 * else goes straight to the file. Who may open what is decided in
 * libraryEntryMeta, under the same rules as the library list.
 */
export default async function LibraryReadPage({
  params,
}: {
  params: Promise<{ source: string; id: string }>;
}) {
  const { source, id } = await params;
  const tenant = await requireTenant();
  const session = await requireSession();
  const t = await pageT();

  const entry = await libraryEntryMeta(session, source, id);
  if (!entry) notFound();
  const kind = readerKind(entry.mimeType, entry.filename);
  const download = source === "regulator" ? `${entry.src}?download=1` : entry.src;
  if (!kind) redirect(download);

  return (
    <AppShell tenant={tenant} session={session}>
      <BackLink />
      <div className="mb-4 mt-2 flex flex-wrap items-baseline gap-x-4">
        <h1 className="text-xl font-semibold">{entry.title}</h1>
        {/* The page reader carries its own Download; a picture does not. */}
        {kind === "image" ? (
          <a href={download} className="text-sm text-[var(--muted)] underline underline-offset-2">
            {t("library.download")}
          </a>
        ) : null}
      </div>
      <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        {kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entry.src} alt={entry.title} className="mx-auto block max-w-full" />
        ) : (
          <PageReader src={entry.src} downloadHref={download} kind={kind} />
        )}
      </section>
    </AppShell>
  );
}
