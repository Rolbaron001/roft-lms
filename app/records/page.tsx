import Link from "next/link";
import { redirect } from "next/navigation";
import { pageDates, pageT, requireSession, requireTenant } from "@/lib/request";
import { maybe } from "@/lib/i18n";
import {
  disposalRegister,
  expiringDocuments,
  retentionDue,
} from "@/lib/records";
import { dateInZone } from "@/lib/timezone";
import { addWorkingDays } from "@/lib/working-days";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { PageNav } from "@/components/page-nav";
import { DisposalForm } from "./forms";

/**
 * Records and retention: what is about to expire, what has passed its
 * retention period, and the register of what was done with it.
 *
 * The documents themselves moved to the library on 8 December 2026 (Roland:
 * one library, on shelves), so this page is the records-management side of
 * them, for staff. Anybody else is sent to the library.
 */
export default async function RecordsPage() {
  const tenant = await requireTenant();
  const session = await requireSession();
  if (!session.permissions.includes("records:read")) redirect("/library");
  const t = await pageT();
  const { day } = await pageDates();

  const canManage = session.permissions.includes("records:manage");
  const today = dateInZone(new Date(), tenant.timezone);
  // Sixty working days is about a quarter, which is long enough to renew a tax
  // clearance and short enough that the list is not permanently full.
  const horizon = addWorkingDays(today, 60);

  const [expiring, due, register] = await Promise.all([
    expiringDocuments(session, today, horizon),
    canManage ? retentionDue(session, today) : Promise.resolve([]),
    disposalRegister(session),
  ]);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("records.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">
          {t("records.intro")}{" "}
          <Link href="/library" className="font-medium text-[var(--ink,inherit)] underline underline-offset-2">
            {t("records.libraryLink")}
          </Link>
        </p>
      </div>

      <PageNav />

      {expiring.length > 0 ? (
        <div className="mb-6">
          <Card section={{ id: "expiring", label: t("records.expiring", { count: expiring.length }) }} title={t("records.expiring", { count: expiring.length })} description={t("records.expiringNote")}>
            <ul className="space-y-1 text-sm">
              {expiring.map((row) => (
                <li key={row.id}>
                  <span className="font-medium">{row.title}</span>
                  <span
                    className={
                      row.expiresOn && row.expiresOn < today
                        ? "ml-2 text-[var(--danger)]"
                        : "ml-2 text-[var(--muted)]"
                    }
                  >
                    {row.expiresOn && row.expiresOn < today
                      ? t("records.expired", { date: day(row.expiresOn) })
                      : t("records.expires", { date: day(row.expiresOn) })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      {expiring.length === 0 && due.length === 0 && register.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--muted)]">{t("records.nothingDue")}</p>
        </Card>
      ) : null}

      {canManage && due.length > 0 ? (
        <div className="mt-6">
          <Card section={{ id: "retention", label: t("records.retention", { count: due.length }) }} title={t("records.retention", { count: due.length })} description={t("records.retentionNote")}>
            <ul className="space-y-4 text-sm">
              {due.map((row) => (
                <li key={row.userId}>
                  <p>
                    <Link
                      href={`/people/${row.userId}`}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    <span className="ml-2 text-[var(--muted)]">
                      {t("records.certified", { certified: row.certifiedOn, due: row.dueOn })}
                    </span>
                  </p>
                  <DisposalForm
                    learnerId={row.userId}
                    name={row.name}
                    dueOn={row.dueOn}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      {register.length > 0 ? (
        <div className="mt-6">
          <Card section={{ id: "register", label: t("records.register") }} title={t("records.register")} description={t("records.registerNote")}>
            <ul className="space-y-1 text-sm">
              {register.map((row) => (
                <li key={row.id} className="flex flex-wrap gap-x-3">
                  <span className="font-medium">{maybe(t, `records.decision.${row.status}`) ?? row.status}</span>
                  <span className="text-[var(--muted)]">
                    {maybe(t, `records.subject.${row.subject}`) ?? row.subject} ·{" "}
                    {t("records.due", { date: day(row.dueOn) })}
                  </span>
                  {row.firstName ? (
                    <span className="text-[var(--muted)]">
                      {t("records.by", { name: `${row.firstName} ${row.lastName}` })}
                    </span>
                  ) : null}
                  {row.reason ? <span>{row.reason}</span> : null}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
