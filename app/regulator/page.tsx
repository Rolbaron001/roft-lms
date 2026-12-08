import { pageDates, pageT, requirePermission, requireTenant } from "@/lib/request";
import { REGULATOR_KINDS, viewableInBrowser } from "@/lib/regulator-catalogue";
import { regulatorLibrary } from "@/lib/regulator-library";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { PageNav } from "@/components/page-nav";
import { RegulatorUploadForm } from "./upload-form";

/**
 * The regulator library (job sheet D119, 8 December 2026).
 *
 * The QCTO's policies, guidelines, templates, forms and circulars that the
 * platform is built to follow, each with a line saying what it governs. One
 * copy for every provider; read by staff, never by learners. A PDF or picture
 * opens in a new tab; other files download.
 */
export default async function RegulatorPage() {
  const tenant = await requireTenant();
  const session = await requirePermission("regulator:read");
  const t = await pageT();
  const { day } = await pageDates();
  const canManage = session.permissions.includes("platform:manage_tenants");

  const documents = await regulatorLibrary(session);
  const current = documents.filter((row) => row.status === "current");
  const superseded = documents.filter((row) => row.status !== "current");

  const megabytes = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const type = (filename: string) => (filename.split(".").pop() ?? "").toUpperCase();

  const row = (document: (typeof documents)[number]) => {
    const viewable = viewableInBrowser(document.mimeType);
    const href = `/api/regulator/${document.id}`;
    // A full date in the provider's style; a month or year as the document gives it.
    const issued = document.issuedOn && /^\d{4}-\d{2}-\d{2}$/.test(document.issuedOn) ? day(document.issuedOn) : document.issuedOn;
    const facts = [document.issuer, document.reference, issued].filter(Boolean).join(" · ");
    return (
      <li key={document.id} className="py-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <a
            href={href}
            {...(viewable ? { target: "_blank", rel: "noopener" } : {})}
            className="font-medium underline underline-offset-2"
          >
            {document.title}
          </a>
          <span className="text-xs text-[var(--muted)]">
            {type(document.filename)}, {megabytes(document.sizeBytes)}
          </span>
          {viewable ? (
            <a href={`${href}?download=1`} className="text-xs text-[var(--muted)] underline underline-offset-2">
              {t("regulator.download")}
            </a>
          ) : null}
        </div>
        {facts ? <p className="text-xs text-[var(--muted)]">{facts}</p> : null}
        {document.governs ? (
          <p className="mt-0.5 text-sm">
            <span className="text-[var(--muted)]">{t("regulator.governs")} </span>
            {document.governs}
          </p>
        ) : null}
      </li>
    );
  };

  const kinds = REGULATOR_KINDS.filter((kind) => current.some((document) => document.kind === kind));
  const other = current.filter((document) => !(REGULATOR_KINDS as readonly string[]).includes(document.kind));

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("regulator.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("regulator.intro")}</p>
      </div>

      <PageNav />

      {current.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--muted)]">{canManage ? t("regulator.emptyManage") : t("regulator.empty")}</p>
        </Card>
      ) : null}

      <div className="space-y-6">
        {kinds.map((kind) => {
          const label = t(`regulator.kinds.${kind}`);
          return (
            <Card key={kind} section={{ id: kind, label }} title={label}>
              <ul className="divide-y divide-[var(--border)]">
                {current.filter((document) => document.kind === kind).map(row)}
              </ul>
            </Card>
          );
        })}

        {other.length > 0 ? (
          <Card section={{ id: "other", label: t("regulator.kinds.other") }} title={t("regulator.kinds.other")}>
            <ul className="divide-y divide-[var(--border)]">{other.map(row)}</ul>
          </Card>
        ) : null}

        {superseded.length > 0 ? (
          <Card
            section={{ id: "superseded", label: t("regulator.superseded") }}
            title={t("regulator.superseded")}
            description={t("regulator.supersededNote")}
          >
            <ul className="divide-y divide-[var(--border)]">{superseded.map(row)}</ul>
          </Card>
        ) : null}

        {canManage ? (
          <Card
            section={{ id: "add", label: t("regulator.addTitle") }}
            title={t("regulator.addTitle")}
            description={t("regulator.addNote")}
          >
            <RegulatorUploadForm current={current.map((document) => ({ id: document.id, title: document.title }))} />
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
