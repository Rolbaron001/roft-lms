import Link from "next/link";
import { notFound } from "next/navigation";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { ChecklistError, cohortChecklistForStaff } from "@/lib/cohort-checklist";
import { AppShell, Card } from "@/components/app-shell";
import { Guide } from "@/components/ui";
import { CohortNav } from "@/components/cohort-nav";
import { ChecklistLines } from "@/app/checklist/checklist-lines";
import { FinaliseForm, ResendForm, StartChecklistForm } from "@/app/checklist/checklist-forms";

/**
 * The cohort's evidentiary checklist (D130; Roland and Heidi, 15 December
 * 2026): the documents the employer or project manager provides for the
 * B-BBEE scorecard and the SARS learnership audit, beside the provider's own.
 * Staff start it here by sending a link, then accept or return each document
 * and finalise it.
 */
export default async function CohortChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const session = await requirePermission("checklist:manage");
  const { t, day } = await pageLocale();

  let data;
  try {
    data = await cohortChecklistForStaff(session, id);
  } catch (error) {
    if (error instanceof ChecklistError) notFound();
    throw error;
  }
  const { cohort, view, templates } = data;
  const confirmed = templates.filter((one) => one.confirmed);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-4">
        <Link href={`/cohorts/${id}`} className="text-sm text-[var(--muted)] hover:underline">
          ← {cohort.name}
        </Link>
        <h1 className="mt-2 text-xl font-semibold">{t("ckl.cohort.title", { cohort: cohort.name })}</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--muted)]">{t("ckl.cohort.intro")}</p>
      </div>

      <CohortNav cohortId={id} current="checklist" />

      {!view ? (
        <Card
          title={t("ckl.cohort.start")}
          guide={<Guide label={t("ckl.howItWorks")} points={[t("ckl.cohort.step1"), t("ckl.cohort.step2"), t("ckl.cohort.step3"), t("ckl.cohort.step4")]} />}
        >
          {confirmed.length ? (
            <StartChecklistForm cohortId={id} templates={confirmed} />
          ) : (
            <p className="text-sm">
              {templates.length ? t("ckl.cohort.noConfirmed") : t("ckl.cohort.noTemplate")}{" "}
              <Link href="/templates/checklists" className="font-medium text-[var(--brand-primary)] hover:underline">
                {t("ckl.cohort.toTemplates")} →
              </Link>
            </p>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          <Card title={t("ckl.cohort.contact")}>
            <div className="space-y-3 text-sm">
              {view.checklist.contactRemovedAt ? (
                <p>{t("ckl.cohort.removed", { date: day(view.checklist.contactRemovedAt, { short: true }) })}</p>
              ) : view.contact?.identified ? (
                <>
                  <p>
                    <span className="font-medium">{view.contact.name}</span> ({view.contact.email})
                    {view.checklist.contactDetails?.capacity ? ` · ${t(`ckl.capacity.${view.checklist.contactDetails.capacity}`)}` : ""}
                    {view.checklist.contactDetails?.designation ? ` · ${view.checklist.contactDetails.designation}` : ""}
                    {view.checklist.contactDetails?.companyName ? ` · ${view.checklist.contactDetails.companyName}` : ""}
                    {view.checklist.contactDetails?.cellNumber ? ` · ${view.checklist.contactDetails.cellNumber}` : ""}
                  </p>
                  <p className="text-[var(--muted)]">
                    {view.contact.lastLoginAt ? t("ckl.cohort.lastSignIn", { date: day(view.contact.lastLoginAt, { short: true }) }) : null}
                  </p>
                  <ResendForm cohortId={id} checklistId={view.checklist.id} canChangeEmail={false} />
                </>
              ) : (
                <>
                  <p>{t("ckl.cohort.notOpened", { email: view.checklist.contactEmail, date: view.inviteSentAt ? day(view.inviteSentAt, { short: true }) : "" })}</p>
                  <ResendForm cohortId={id} checklistId={view.checklist.id} canChangeEmail />
                </>
              )}
              <p className="text-[var(--muted)]">
                {t("ckl.cohort.outstanding", { contact: view.outstanding.contact, provider: view.outstanding.provider })}
              </p>
            </div>
          </Card>

          <ChecklistLines view={view} as="staff" t={t} day={day} />

          <Card title={t("ckl.finaliseTitle")} description={view.checklist.finalisedAt ? t("ckl.finalisedOn", { date: day(view.checklist.finalisedAt, { short: true }) }) : t("ckl.finaliseNote")}>
            <FinaliseForm cohortId={id} checklistId={view.checklist.id} finalised={view.checklist.finalisedAt !== null} />
          </Card>
        </div>
      )}
    </AppShell>
  );
}
