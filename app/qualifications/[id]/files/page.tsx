import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { pageT, requirePermission, requireTenant } from "@/lib/request";
import { inOrder } from "@/lib/programme-filing";
import { programmeFiles } from "@/lib/programme-files";
import { AppShell } from "@/components/app-shell";

/** A programme's files: opens at its first document, or says where documents are added (D138). */
export default async function ProgrammeFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("qualification:manage");
  const found = await programmeFiles(session, id);
  if (!found) notFound();
  const marked = found.files.find((f) => f.markedAt);
  const first = marked ?? inOrder(found.tree)[0];
  if (first) redirect(`/qualifications/${id}/files/${first.id}`);
  const t = await pageT();
  return (
    <AppShell tenant={tenant} session={session}>
      <Link href={`/qualifications/${id}`} className="text-sm text-[var(--muted)] hover:underline">
        ← {found.title}
      </Link>
      <h1 className="mb-2 mt-2 text-xl font-semibold">{t("files.title")}</h1>
      <p className="text-sm text-[var(--muted)]">
        {t("files.none")}{" "}
        <Link href={`/qualifications/${id}#documents`} className="font-medium text-[var(--brand-primary)] underline underline-offset-2">
          {t("files.upload")}
        </Link>
      </p>
    </AppShell>
  );
}
