import { redirect } from "next/navigation";
import { pageDates, pageT, requireSession, requireTenant } from "@/lib/request";
import { rplApplicationsInProgress, rplModerationQueue } from "@/lib/recognition";
import { AdvisoryStep, DecideAppealStep, DiagnosticStep, JudgementStep, LodgeAppealStep } from "./application-steps";
import { listQualifications } from "@/lib/authoring";
import { listPeople } from "@/lib/people";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { OpenApplication } from "./open-application";
import { ModerateJudgement } from "./moderate-judgement";
import { RecordTransfer } from "./record-transfer";

/**
 * Recognition of Prior Learning, and credit transfer.
 *
 * This screen did not exist. The whole module behind it did - applications,
 * advisory, judgement, moderation, exemption ceilings, credit transfer, all
 * tested - and none of it could be reached by anybody using the platform. A
 * provider is required to offer RPL under the OQSF, so the honest description
 * of that state is that the platform claimed a capability it did not deliver.
 *
 * The order on this page is the order of the process, because the process is
 * the part people get wrong: an application, then advisory, then a judgement
 * per module, then moderation by somebody else, and only then does anything
 * count. Credit transfer sits apart because it is a different thing - somebody
 * already holds a qualification whose outcomes cover a module - and it does not
 * go through advisory.
 */
export default async function RecognitionPage() {
  const tenant = await requireTenant();
  const session = await requireSession();

  const canManage = session.permissions.includes("recognition:manage");
  const canModerate = session.permissions.includes("assessment:moderate");

  if (!canManage && !canModerate) redirect("/not-permitted");
  const t = await pageT();
  const { day } = await pageDates();

  const [queue, qualifications, learners, applications] = await Promise.all([
    canModerate ? rplModerationQueue(session) : Promise.resolve([]),
    canManage ? listQualifications(session) : Promise.resolve([]),
    canManage && session.permissions.includes("user:read")
      ? listPeople(session)
      : Promise.resolve([]),
    canManage ? rplApplicationsInProgress(session) : Promise.resolve([]),
  ]);

  const people = learners.map((row) => ({
    id: row.id,
    label: `${row.firstName} ${row.lastName}`,
  }));

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("rpl.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("rpl.intro")}</p>
      </div>

      {canModerate ? (
        <div className="mb-6">
          <Card
            title={
              queue.length === 0
                ? t("rpl.noneWaiting")
                : t("rpl.waiting", { count: queue.length })
            }
            description={t("rpl.waitingIntro")}
          >
            {queue.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("rpl.appearHere")}</p>
            ) : (
              <ul className="space-y-4">
                {queue.map((row) => (
                  <li
                    key={row.id}
                    className="rounded-md border border-[var(--border)] p-4"
                  >
                    <p className="text-sm font-medium">
                      {row.learnerFirstName} {row.learnerLastName}
                      <span className="ml-2 font-normal text-[var(--muted)]">
                        {row.moduleCode} {row.moduleTitle}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {t("rpl.judged", {
                        outcome: row.competent ? t("outcome.competent") : t("outcome.not_yet_competent"),
                        date: day(row.judgedOn),
                      })}
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-sm">
                      {row.rationale}
                    </p>
                    <ModerateJudgement judgementId={row.id} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {canManage ? (
        <>
          {/* Each application with its next step (D128): it could be opened and then nothing. */}
          <div className="mb-6">
            <Card
              section={{ id: "applications", label: t("rpl.inProgress") }}
              title={t("rpl.inProgress")}
              description={t("rpl.inProgressIntro")}
            >
              {applications.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("rpl.noneInProgress")}</p>
              ) : (
                <ul className="space-y-4">
                  {applications.map((row) => {
                    const judged = new Set(row.judgements.map((one) => one.curriculumModuleId));
                    const toJudge = row.modules.filter((one) => !judged.has(one.id));
                    return (
                      <li key={row.id} id={`application-${row.id}`} className="scroll-mt-24 rounded-md border border-[var(--border)] p-4 text-sm">
                        <p className="font-medium">
                          {row.learnerFirstName} {row.learnerLastName}
                          <span className="ml-2 font-normal text-[var(--muted)]">{row.qualificationTitle}</span>
                        </p>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {[
                            t("rpl.appliedOnDay", { date: day(row.appliedOn) }),
                            row.diagnosticOn ? t("rpl.diagnosedOnDay", { date: day(row.diagnosticOn) }) : null,
                            row.advisedOn ? t("rpl.advisedOnDay", { date: day(row.advisedOn) }) : null,
                            row.judgements.length > 0
                              ? t("rpl.judgedCount", { judged: row.judgements.length, total: row.modules.length, moderated: row.judgements.filter((one) => one.moderatedAt).length })
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>

                        {row.appealLodgedOn && !row.appealDecidedOn ? (
                          <div className="mt-2">
                            <p className="font-medium">{t("rpl.appealOpen", { date: day(row.appealLodgedOn) })}</p>
                            <p className="whitespace-pre-wrap">{row.appealGrounds}</p>
                            <DecideAppealStep applicationId={row.id} />
                          </div>
                        ) : !row.diagnosticOn ? (
                          <div className="mt-2">
                            <p className="font-medium">{t("rpl.next.diagnostic")}</p>
                            <DiagnosticStep applicationId={row.id} />
                          </div>
                        ) : !row.advisedOn ? (
                          <div className="mt-2">
                            <p className="font-medium">{t("rpl.next.advisory")}</p>
                            <AdvisoryStep applicationId={row.id} />
                          </div>
                        ) : (
                          <>
                            {toJudge.length > 0 ? (
                              <div className="mt-2">
                                <p className="font-medium">{t("rpl.next.judgement", { count: toJudge.length })}</p>
                                <JudgementStep applicationId={row.id} modules={toJudge} />
                              </div>
                            ) : (
                              <p className="mt-2">{t("rpl.allJudged")}</p>
                            )}
                            {row.judgements.length > 0 && !row.appealLodgedOn ? (
                              <details className="mt-3">
                                <summary className="cursor-pointer text-[var(--brand-primary)]">{t("rpl.recordAppeal")}</summary>
                                <LodgeAppealStep applicationId={row.id} />
                              </details>
                            ) : null}
                            {row.appealDecidedOn ? (
                              <p className="mt-2 text-[var(--muted)]">
                                {t(row.appealUpheld ? "rpl.appealWasUpheld" : "rpl.appealWasDismissed", { date: day(row.appealDecidedOn) })}
                              </p>
                            ) : null}
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <div className="mb-6">
            <Card title={t("rpl.open")} description={t("rpl.openIntro")}>
              <OpenApplication
                learners={people}
                qualifications={qualifications.map((row) => ({
                  id: row.id,
                  label: row.title,
                }))}
              />
            </Card>
          </div>

          <Card title={t("rpl.transfer")} description={t("rpl.transferIntro")}>
            <RecordTransfer learners={people} />
          </Card>
        </>
      ) : null}
    </AppShell>
  );
}
