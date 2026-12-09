import Link from "next/link";
import { redirect } from "next/navigation";
import { pageLocale, requireSession, requireTenant } from "@/lib/request";
import { statementsAwaitingRelease } from "@/lib/statement-of-results";
import { AppShell, Card } from "@/components/app-shell";

/**
 * Statements of Results waiting to be checked and signed (D108): every one
 * issued, by a person or by the platform on completing a study unit, starts
 * here and reaches the learner only once released.
 */
export default async function StatementsAwaitingPage() {
  const tenant = await requireTenant();
  const session = await requireSession();
  if (!session.permissions.includes("certificate:issue")) redirect("/not-permitted");
  const { t, day } = await pageLocale();
  const waiting = await statementsAwaitingRelease(session);

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("sor.awaitingTitle")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("sor.awaitingIntro")}</p>
      </div>
      {waiting.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--muted)]">{t("sor.awaitingNone")}</p>
        </Card>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {waiting.map((row) => (
            <li key={row.id}>
              <Link href={`/statements/${row.id}`} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 hover:bg-[var(--border)]/20">
                <span>
                  <span className="font-medium">
                    {row.statement.learner.firstName} {row.statement.learner.lastName}
                  </span>
                  <span className="ml-2 text-sm text-[var(--muted)]">
                    {row.statement.studyUnit
                      ? `${row.statement.studyUnit.code}: ${row.statement.studyUnit.title}`
                      : row.statement.qualification.title}
                  </span>
                </span>
                <span className="text-xs text-[var(--muted)]">{t("sor.issuedOn", { date: day(row.issuedAt) })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AppShell>
  );
}
