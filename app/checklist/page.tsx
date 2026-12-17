import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { myChecklists } from "@/lib/cohort-checklist";
import { AppShell } from "@/components/app-shell";
import { ChecklistLines } from "./checklist-lines";
import { ContactJourney } from "@/components/contact-journey";

/**
 * The cohort contact's one page (D130): the checklist of each cohort they
 * provide documents for. A person with only the Cohort contact role is kept
 * to this page and their password (lib/request.ts).
 */
export default async function ContactChecklistPage() {
  const tenant = await requireTenant();
  const session = await requirePermission("checklist:contribute");
  const { t, day } = await pageLocale();
  const views = await myChecklists(session);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("ckl.contact.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("ckl.contact.intro", { provider: tenant.displayName })}</p>
      </div>
      {views.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("ckl.contact.none")}</p> : null}
      {views.map((view) => (
        <div key={view.checklist.id} className="mb-10">
          <h2 className="mb-1 text-lg font-semibold">{view.cohort.name}</h2>
          <p className="mb-4 text-sm text-[var(--muted)]">
            {view.cohort.qualification ? `${view.cohort.qualification} · ` : ""}
            {t("ckl.contact.starts", { date: day(view.cohort.startDate) })}
            {" · "}
            {view.checklist.finalisedAt
              ? t("ckl.finalisedOn", { date: day(view.checklist.finalisedAt, { short: true }) })
              : t("ckl.contact.outstanding", { count: view.outstanding.contact })}
          </p>
          {/* What to do now and how far along it is, numbered (D137). */}
          <ContactJourney view={view} today={new Date().toISOString().slice(0, 10)} />
          <ChecklistLines view={view} as="contact" t={t} day={day} />
        </div>
      ))}
    </AppShell>
  );
}
