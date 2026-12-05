import Link from "next/link";
import { pageLocale, requirePermission, requireTenant } from "@/lib/request";
import { listCohorts } from "@/lib/cohorts";
import { AppShell } from "@/components/app-shell";
import { Card, Guide } from "@/components/ui";
import { EmptyState } from "@/components/empty-state";
import { PaymentForm } from "@/app/cohorts/[id]/payment-form";

/**
 * Invoicing and payment for every cohort, on one page (Heidi, 4 December
 * 2026: the finance record of a cohort is not a step within it). The card is
 * the one the cohort used to carry as its Payment step; the cohort is chosen
 * from a list above the fields. Beneath it, every cohort with what is
 * recorded, each a way to choose it.
 *
 * A learner paying their own way is not recorded here: theirs is a proof of
 * payment against them, on their own record (job sheet D73).
 */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ cohort?: string }> }) {
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const { t, day } = await pageLocale();
  const canManage = session.permissions.includes("enrolment:manage");

  const cohorts = (await listCohorts(session)).filter((one) => one.status !== "cancelled");
  const { cohort: wanted } = await searchParams;
  // The cohort asked for; otherwise the first one with no payment recorded.
  const chosen =
    cohorts.find((one) => one.id === wanted) ?? cohorts.find((one) => !one.paymentReceivedAt) ?? cohorts[0] ?? null;

  const stateOf = (one: (typeof cohorts)[number]) =>
    one.paymentReceivedAt
      ? one.paymentReference
        ? t("cohort.paidRef", { reference: one.paymentReference })
        : t("cohort.paid")
      : one.invoicedAt
        ? t("cohort.invoiced")
        : t("cohort.nothingRecorded");
  const how = t("guide.how");

  return (
    <AppShell tenant={tenant} session={session}>
      <h1 className="text-xl font-semibold">{t("payments.title")}</h1>
      <p className="mt-1 mb-6 text-sm text-[var(--muted)]">{t("payments.intro")}</p>

      {chosen === null ? (
        <EmptyState title={t("payments.none")} />
      ) : (
        <div className="space-y-6">
          <Card
            title={t("cohort.payment")}
            description={stateOf(chosen)}
            guide={
              canManage ? (
                <Guide
                  label={how}
                  points={[t("cohortGuide.payment.1"), t("cohortGuide.payment.2"), t("cohortGuide.payment.3")]}
                />
              ) : undefined
            }
          >
            {canManage ? (
              <PaymentForm
                key={chosen.id}
                cohortId={chosen.id}
                invoicedAt={chosen.invoicedAt}
                paymentReceivedAt={chosen.paymentReceivedAt}
                reference={chosen.paymentReference}
                clientName={chosen.clientName}
                cohorts={cohorts.map((one) => ({ id: one.id, name: one.name }))}
              />
            ) : (
              <p className="text-sm text-[var(--muted)]">{t("cohortView.paymentReadOnly")}</p>
            )}
          </Card>

          <Card title={t("payments.all")}>
            <ul className="divide-y divide-[var(--border)] text-sm">
              {cohorts.map((one) => (
                <li key={one.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                  <span>
                    {one.id === chosen.id ? (
                      <span className="font-semibold">{one.name}</span>
                    ) : (
                      <Link href={`/payments?cohort=${one.id}`} className="text-[var(--brand-primary)] hover:underline">
                        {one.name}
                      </Link>
                    )}
                    <span className="ml-2 text-xs text-[var(--muted)]">{t("cohort.starts", { date: day(one.startDate) })}</span>
                  </span>
                  <span className="text-[var(--muted)]">{stateOf(one)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
