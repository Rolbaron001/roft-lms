import Link from "next/link";
import { redirect } from "next/navigation";
import { pageDates, pageT, requireSession, requireTenant } from "@/lib/request";
import { maybe } from "@/lib/i18n";
import {
  fileHref,
  libraryView,
  openHref,
  SHELVES,
  snippetParts,
  type LibraryEntry,
  type Shelf,
} from "@/lib/document-library";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { FileDocument } from "@/app/records/forms";
import { RegulatorUploadForm } from "./regulator-upload-form";

/**
 * The library (Roland, 8 December 2026): every document in one place, on
 * shelves, with a search that looks inside the documents.
 *
 * Staff see every shelf: the provider's own (policies, accreditation,
 * contracts, statutory, operational, other), the Learner shelf, and the
 * regulator's documents. A learner sees the Learner shelf and nothing else.
 * Retention and the disposal register stay on the records page, for staff.
 */
export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; shelf?: string; superseded?: string }>;
}) {
  const tenant = await requireTenant();
  const session = await requireSession();
  if (session.permissions.includes("guest:preview")) redirect("/");
  const t = await pageT();
  const { day } = await pageDates();
  const params = await searchParams;

  const showSuperseded = params.superseded === "1" && session.permissions.includes("records:read");
  const view = await libraryView(session, { query: params.q, includeSuperseded: showSuperseded });
  const chosen = view.shelves.includes(params.shelf as Shelf) ? (params.shelf as Shelf) : null;
  const visible = chosen ? view.entries.filter((entry) => entry.shelf === chosen) : view.entries;
  const staff = session.permissions.includes("records:read") || session.permissions.includes("regulator:read");
  const canFile = session.permissions.includes("records:manage");
  const canLoadRegulator = session.permissions.includes("platform:manage_tenants");

  const shelfLabel = (shelf: Shelf) => t(`library.shelf.${shelf}`);
  const count = (shelf: Shelf) => view.entries.filter((entry) => entry.shelf === shelf).length;
  const link = (changes: { shelf?: string | null; q?: string | null; superseded?: boolean }) => {
    const next = new URLSearchParams();
    const shelf = changes.shelf === undefined ? chosen : changes.shelf;
    const q = changes.q === undefined ? view.query : changes.q;
    if (q) next.set("q", q);
    if (shelf) next.set("shelf", shelf);
    if (changes.superseded ?? showSuperseded) next.set("superseded", "1");
    const text = next.toString();
    return text ? `/library?${text}` : "/library";
  };

  const size = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const type = (filename: string) => (filename.split(".").pop() ?? "").toUpperCase();
  const date = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? day(value) : value);

  const row = (entry: LibraryEntry, showShelf: boolean) => (
    <li key={`${entry.source}-${entry.id}`} className="py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <a href={openHref(entry)} className="font-medium underline underline-offset-2">
          {entry.title}
        </a>
        <span className="text-xs text-[var(--muted)]">
          {type(entry.filename)}, {size(entry.sizeBytes)}
        </span>
        <a href={fileHref(entry)} className="text-xs text-[var(--muted)] underline underline-offset-2">
          {t("library.download")}
        </a>
        {canFile && entry.source === "provider" ? (
          <Link href={`/documents/${entry.id}`} className="text-xs text-[var(--muted)] underline underline-offset-2">
            {t("library.details")}
          </Link>
        ) : null}
      </div>
      <p className="text-xs text-[var(--muted)]">
        {[
          showShelf ? shelfLabel(entry.shelf) : null,
          entry.kind ? (maybe(t, `regulator.kind.${entry.kind}`) ?? entry.kind) : null,
          ...entry.facts.map(date),
          entry.status !== "current" ? (maybe(t, `library.status.${entry.status}`) ?? entry.status) : null,
          staff && entry.forLearners && entry.shelf !== "learners" ? t("library.alsoLearners") : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {entry.snippet ? (
        <p className="mt-0.5 text-sm text-[var(--muted)]">
          …
          {snippetParts(entry.snippet).map((part, index) =>
            part.hit ? (
              <mark key={index} className="rounded bg-[#FBEFD2] px-0.5 text-[var(--ink,inherit)]">
                {part.text}
              </mark>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
          …
        </p>
      ) : entry.note ? (
        <p className="mt-0.5 text-sm">
          {entry.source === "regulator" ? <span className="text-[var(--muted)]">{t("library.governs")} </span> : null}
          {entry.note}
        </p>
      ) : null}
    </li>
  );

  const shelvesShown = chosen ? [chosen] : view.shelves;

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-5">
        <h1 className="text-xl font-semibold">{t("library.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">
          {staff ? t("library.intro") : t("library.introLearner", { provider: tenant.displayName })}
        </p>
      </div>

      <form action="/library" method="get" className="mb-3 flex max-w-2xl gap-2">
        <input
          type="search"
          name="q"
          defaultValue={view.query ?? ""}
          placeholder={t("library.searchHint")}
          aria-label={t("library.search")}
          className="flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
        {chosen ? <input type="hidden" name="shelf" value={chosen} /> : null}
        <button type="submit" className="rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white">
          {t("library.search")}
        </button>
      </form>

      {view.shelves.length > 1 ? (
        <nav aria-label={t("library.shelves")} className="mb-5 flex flex-wrap gap-2 text-sm">
          <Link
            href={link({ shelf: null })}
            className={`rounded-full border px-3 py-1 ${chosen ? "border-[var(--border)]" : "border-[var(--brand-primary)] font-medium"}`}
          >
            {t("library.all")} ({view.entries.length})
          </Link>
          {view.shelves.map((shelf) => (
            <Link
              key={shelf}
              href={link({ shelf })}
              className={`rounded-full border px-3 py-1 ${chosen === shelf ? "border-[var(--brand-primary)] font-medium" : "border-[var(--border)]"}`}
            >
              {shelfLabel(shelf)} ({count(shelf)})
            </Link>
          ))}
        </nav>
      ) : null}

      {view.query ? (
        <Card title={t("library.results", { count: visible.length, query: view.query })}>
          {visible.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              {t("library.noResults")}{" "}
              <Link href={link({ q: null })} className="underline underline-offset-2">
                {t("library.clear")}
              </Link>
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">{visible.map((entry) => row(entry, true))}</ul>
          )}
        </Card>
      ) : (
        <div className="space-y-5">
          {SHELVES.filter((shelf) => shelvesShown.includes(shelf)).map((shelf) => {
            const entries = visible.filter((entry) => entry.shelf === shelf);
            if (entries.length === 0 && !chosen) return null;
            return (
              <Card key={shelf} title={shelfLabel(shelf)} description={maybe(t, `library.shelfNote.${shelf}`) ?? undefined}>
                {entries.length === 0 ? (
                  <p className="text-sm text-[var(--muted)]">{t("library.emptyShelf")}</p>
                ) : (
                  <ul className="divide-y divide-[var(--border)]">{entries.map((entry) => row(entry, false))}</ul>
                )}
              </Card>
            );
          })}
          {view.entries.length === 0 ? (
            <Card>
              <p className="text-sm text-[var(--muted)]">{t("library.empty")}</p>
            </Card>
          ) : null}
        </div>
      )}

      {session.permissions.includes("records:read") ? (
        <p className="mt-4 text-sm">
          <Link href={link({ superseded: !showSuperseded })} className="text-[var(--muted)] underline underline-offset-2">
            {showSuperseded ? t("library.hideSuperseded") : t("library.showSuperseded")}
          </Link>
        </p>
      ) : null}

      {canFile ? (
        <div className="mt-6">
          <Card title={t("library.fileTitle")} description={t("library.fileNote")}>
            <FileDocument
              current={view.entries
                .filter((entry) => entry.source === "provider" && entry.status === "current")
                .map((entry) => ({ id: entry.id, title: entry.title, version: null }))}
            />
          </Card>
        </div>
      ) : null}

      {canLoadRegulator ? (
        <div className="mt-6">
          <Card title={t("regulator.addTitle")} description={t("regulator.addNote")}>
            <RegulatorUploadForm
              current={view.entries
                .filter((entry) => entry.source === "regulator" && entry.status === "current")
                .map((entry) => ({ id: entry.id, title: entry.title }))}
            />
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
