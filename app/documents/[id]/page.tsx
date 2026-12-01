import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { programmeDocuments } from "@/db/schema";
import { requireSession, requireTenant } from "@/lib/request";
import { AppShell } from "@/components/app-shell";
import { PageReader } from "@/components/page-reader";
import { BackLink } from "./back-link";
import { RemoveDocumentForm } from "./remove-form";
import { CorrectDocumentForm } from "./correct-form";
import { LIBRARY_CATEGORIES } from "@/lib/records";

/**
 * A filed document, read in the page as its own pages (Roland, 19 November
 * 2026: any user "must be able to read a document comfortably from the app").
 * A PDF or Word file opens in the page reader; anything else downloads, as
 * before. Who may read it is still decided where the bytes are served
 * (app/api/programme-documents/[id]), so a marking memorandum stays with
 * assessors.
 */
const READABLE = /^application\/pdf$|wordprocessingml/;

export default async function DocumentReadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const session = await requireSession();
  const [document] = await withTenant(session.organisationId, (tx) =>
    tx
      .select({ title: programmeDocuments.title, mimeType: programmeDocuments.mimeType, pdf: programmeDocuments.pdfStorageKey, note: programmeDocuments.pdfNote })
      .from(programmeDocuments)
      .where(eq(programmeDocuments.id, id)),
  );
  if (!document) notFound();
  const src = `/api/programme-documents/${id}`;
  // A deck converted to a PDF reads as the PDF; the download stays the deck (D56).
  const asPdf = Boolean(document.pdf);
  const readable = asPdf || READABLE.test(document.mimeType);
  // Whoever manages the programme can take the document off it (D63); for
  // everyone else a file the reader cannot draw simply downloads.
  const mayRemove = session.permissions.includes("qualification:manage");
  if (!readable && !mayRemove) redirect(src);

  return (
    <AppShell tenant={tenant} session={session}>
      <BackLink />
      <h1 className="mb-4 mt-2 text-xl font-semibold">{document.title}</h1>
      {document.note ? <p className="mb-3 text-sm text-[var(--muted)]">{document.note}</p> : null}
      {readable ? (
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <PageReader
            src={asPdf ? `${src}?as=pdf` : src}
            downloadHref={src}
            kind={asPdf || document.mimeType === "application/pdf" ? "pdf" : "word"}
          />
        </section>
      ) : (
        <a href={src} className="text-sm underline underline-offset-2">
          {document.title}
        </a>
      )}
      {mayRemove ? <CorrectDocumentForm documentId={id} /> : null}
      {mayRemove ? <RemoveDocumentForm documentId={id} categories={LIBRARY_CATEGORIES} /> : null}
    </AppShell>
  );
}
