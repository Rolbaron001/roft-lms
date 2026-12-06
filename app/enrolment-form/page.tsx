import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { pageLocale, requireInReach, requireSession, requireTenant, said } from "@/lib/request";
import {
  EnrolmentFormError,
  getEnrolmentForm,
  identityDisagreements,
  inheritedFor,
} from "@/lib/enrolment-form";
import { labelFor } from "@/lib/learner-codes";
import { AppShell } from "@/components/app-shell";
import { EnrolmentForm } from "./enrolment-form";

/** A stored date of birth as YYYY-MM-DD, read in local time as it was stored. */
const isoDay = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;

/**
 * The learner's enrolment form.
 *
 * One route for two readers, because it is the same document seen from two
 * sides: a learner completing their own, and a coordinator completing one on
 * somebody's behalf. `?learner=<id>` is the second case, and the library
 * refuses it to anybody who may not.
 *
 * Heidi named this form, with the rollout schedule, as the evidence a QCTO
 * monitor asks for on a visit. That is why it records who confirmed it and
 * when, rather than only holding the answers.
 */
export default async function EnrolmentFormPage({
  searchParams,
}: {
  searchParams: Promise<{ learner?: string }>;
}) {
  const { learner: requested } = await searchParams;
  const tenant = await requireTenant();
  const session = await requireSession();
  const { t, day } = await pageLocale();
  const longDate = (value: Date) => day(value);

  const learnerId = requested || session.userId;
  // Staff see only learners on the programmes they are assigned to (lib/staff-scope.ts).
  await requireInReach({ learnerId });

  let view;
  try {
    view = await said(await getEnrolmentForm(session, learnerId));
  } catch (error) {
    if (error instanceof EnrolmentFormError) {
      if (error.reason === "not_permitted") redirect("/not-permitted");
      notFound();
    }
    throw error;
  }

  const inherited = await inheritedFor(session, learnerId);
  const disagreements = identityDisagreements(view.learner);

  const onSomebodyElsesBehalf = learnerId !== session.userId;

  const notRecorded = t("enrolForm.notRecorded");
  const known: [string, string][] = [
    [t("enrolForm.name"), `${view.learner.firstName} ${view.learner.lastName}`],
    [t("enrolForm.idNumber"), view.learner.nationalId ?? notRecorded],
    [t("enrolForm.birth"), view.learner.dateOfBirth ? longDate(view.learner.dateOfBirth) : notRecorded],
    [t("enrolForm.email"), view.learner.email],
    [
      t("enrolForm.population"),
      view.learner.equityCode ? labelFor("equityCode", view.learner.equityCode) : notRecorded,
    ],
    [
      t("enrolForm.disability"),
      view.learner.disabilityCode
        ? labelFor("disabilityStatusCode", view.learner.disabilityCode)
        : notRecorded,
    ],
  ];

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">
          {onSomebodyElsesBehalf
            ? t("enrolForm.titleOther", { name: `${view.learner.firstName} ${view.learner.lastName}` })
            : t("enrolForm.titleOwn")}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">
          {t("enrolForm.intro", { provider: tenant.displayName })}
        </p>
      </div>

      {/*
        Folded away (Roland, 6 December 2026, D104): the form itself comes
        first. What is on record is filled into the form's fields; what is
        still missing opens on demand. A disagreement in the identity number
        stays open, because it needs acting on.
      */}
      <div className="mb-6 space-y-2">
        <details className="group rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
            {t("enrolForm.onRecord")}
            <span className="font-normal text-[var(--muted)]">· {t("enrolForm.onRecordFolded")}</span>
          </summary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {known.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[9rem_1fr] gap-2">
                <dt className="text-sm text-[var(--muted)]">{label}</dt>
                <dd className="text-sm">{value}</dd>
              </div>
            ))}
          </dl>

          {inherited.length > 0 ? (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              {inherited.map((row) => (
                <p key={row.cohortId} className="text-sm">
                  <span className="font-medium">{row.programme}</span>
                  <span className="text-[var(--muted)]">
                    {" "}
                    · {row.cohortName}
                    {" · "}
                    {row.inductionOn
                      ? t("enrolForm.induction", { date: day(row.inductionOn) })
                      : t("enrolForm.noInduction")}
                  </span>
                </p>
              ))}
            </div>
          ) : null}

        </details>

          {disagreements.length > 0 ? (
            <div className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/5 px-3 py-2">
              <p className="text-sm font-medium text-[var(--danger)]">
                {t("enrolForm.doesNotAdd")}
              </p>
              <ul className="mt-1 space-y-1">
                {disagreements.map((problem) => (
                  <li key={problem} className="text-sm text-[var(--danger)]">
                    {problem}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-[var(--muted)]">{t("enrolForm.idNote")}</p>
            </div>
          ) : null}

        {view.outstanding.length > 0 ? (
          <details className="group rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
              {t("enrolForm.stillToAnswer", { count: view.outstanding.length })}
              <span className="font-normal text-[var(--muted)]">· {t("enrolForm.stillNote")}</span>
            </summary>
            <ul className="mt-3 space-y-1.5">
              {view.outstanding.map((item) => (
                <li key={item.field} className="text-sm">
                  <span className="font-medium">{item.field}</span>
                  <span className="block text-xs text-[var(--muted)]">{item.why}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="rounded-lg border border-[var(--success)]/30 bg-[var(--success)]/5 px-4 py-3 text-sm">
            <span className="font-medium">{t("enrolForm.complete")}.</span>{" "}
            {t("enrolForm.confirmed", {
              date: view.profile.confirmedAt ? longDate(view.profile.confirmedAt) : t("enrolForm.recently"),
            })}
          </p>
        )}
      </div>

      {/*
        The printable copy. Heidi named the enrolment form as evidence a QCTO
        monitor asks for, and a screen is not what a monitor is handed.
      */}
      <p className="mb-6">
        <Link
          href={`/enrolment-form/document${onSomebodyElsesBehalf ? `?learner=${learnerId}` : ""}`}
          className="text-sm underline underline-offset-2"
        >
          {t("enrolForm.print")}
        </Link>
        <span className="ml-2 text-sm text-[var(--muted)]">{t("enrolForm.printNote")}</span>
      </p>

      <EnrolmentForm
        learnerId={learnerId}
        profile={view.profile}
        person={{
          firstName: view.learner.firstName,
          lastName: view.learner.lastName,
          email: view.learner.email,
          nationalId: view.learner.nationalId,
          dateOfBirth: view.learner.dateOfBirth ? isoDay(view.learner.dateOfBirth) : null,
          gender: view.learner.gender,
          equityCode: view.learner.equityCode,
          disabilityCode: view.learner.disabilityCode,
        }}
        popiaAgreedAt={view.learner.consentGivenAt}
        readOnlyReason={null}
      />
    </AppShell>
  );
}
