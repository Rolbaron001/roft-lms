import Link from "next/link";
import { notFound } from "next/navigation";
import { pageT, requirePermission, requireTenant, said } from "@/lib/request";
import { RegistrationError, registrationList } from "@/lib/eisa-registration";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { ResultsUpload } from "./results-upload";

/**
 * The registration list for one cohort.
 *
 * Shows everybody, ready or not. A list of only the ready ones answers "who do
 * I enter" and hides the more useful question, which is who is one criterion
 * short and could still make the deadline if somebody moved this week.
 *
 * The file that goes to the quality partner carries only the ready ones.
 */
export default async function EisaCohortPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohortId: string }>;
  searchParams: Promise<{ sitting?: string }>;
}) {
  const { cohortId } = await params;
  const { sitting } = await searchParams;
  const tenant = await requireTenant();
  const session = await requirePermission("enrolment:read_all");
  const t = await pageT();

  let list;
  try {
    list = await said(await registrationList(session, cohortId));
  } catch (error) {
    if (error instanceof RegistrationError) notFound();
    throw error;
  }

  const ready = list.candidates.filter((row) => row.ready);
  const notReady = list.candidates.filter((row) => !row.ready);
  const missingId = ready.filter((row) => !row.nationalId);

  return (
    <AppShell tenant={tenant} session={session}>
      <Link href="/eisa" className="text-sm text-[var(--muted)] hover:underline">
        {t("eisa.back")}
      </Link>

      <h1 className="mt-2 text-xl font-semibold">{list.cohortName}</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {list.qualificationTitle ?? t("eisa.noQualification")} ·{" "}
        {t("eisa.readyOf", { ready: ready.length, total: list.candidates.length })}
      </p>

      {missingId.length > 0 ? (
        <div className="mt-6">
          <Card title={t("eisa.noId", { count: missingId.length })} description={t("eisa.noIdIntro")}>
            <p className="text-sm">
              {missingId.map((row) => `${row.firstName} ${row.lastName}`).join(", ")}
            </p>
          </Card>
        </div>
      ) : null}

      <div className="mt-6">
        <Card title={t("eisa.ready")} description={t("eisa.readyIntro")}>
          {ready.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("eisa.nobodyYet")}</p>
          ) : (
            <>
              <ul className="space-y-1 text-sm">
                {ready.map((row) => (
                  <li key={row.userId}>
                    <Link href={`/people/${row.userId}`} className="hover:underline">
                      {row.lastName}, {row.firstName}
                    </Link>
                    <span className="ml-2 text-[var(--muted)]">
                      {row.nationalId ?? t("eisa.noIdNumber")}
                    </span>
                  </li>
                ))}
              </ul>

              <a
                href={`/eisa/${cohortId}/export${sitting ? `?sitting=${sitting}` : ""}`}
                className="mt-4 inline-block rounded-md bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white"
              >
                {t("eisa.download")}
              </a>
            </>
          )}
        </Card>
      </div>

      {notReady.length > 0 ? (
        <div className="mt-6">
          <Card title={t("eisa.notReady")} description={t("eisa.notReadyIntro")}>
            <ul className="space-y-1 text-sm">
              {[...notReady]
                .sort((a, b) => a.outstanding - b.outstanding)
                .map((row) => (
                  <li key={row.userId}>
                    <Link href={`/people/${row.userId}`} className="hover:underline">
                      {row.lastName}, {row.firstName}
                    </Link>
                    <span className="ml-2 tabular-nums text-[var(--muted)]">
                      {t("eisa.outstanding", { percent: row.percent, count: row.outstanding })}
                    </span>
                  </li>
                ))}
            </ul>
          </Card>
        </div>
      ) : null}

      {/* The partner's results, uploaded and matched (D113). */}
      {session.permissions.includes("enrolment:manage") ? (
        <div className="mt-6">
          <Card
            section={{ id: "partner-results", label: t("results.title") }}
            title={t("results.title")}
            description={t("results.intro")}
          >
            <ResultsUpload cohortId={cohortId} />
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
