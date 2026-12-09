import { and, eq, inArray } from "drizzle-orm";
import { withTenant, type TenantDatabase } from "@/db/client";
import { cohorts, qualifications, regulatorDocuments } from "@/db/schema";
import { recordAudit } from "./audit";
import { readCircular, type CircularChange } from "./circular-read";
import { assertSessionCan, type AuthenticatedSession } from "./session";

/**
 * A programme's registration dates, enforced, and kept up to date from the
 * QCTO's circulars (job sheet D120, 8 December 2026).
 *
 * Each programme holds its registration end and, for skills programmes, its
 * last date for enrolment and last date for achievement. Until now nothing
 * acted on them. The rules, from the documents rather than invented:
 *
 * - **No enrolment after the last date for enrolment.** The Skills Programme
 *   Document says so in those words, and Circular 1 of 2026 gives each
 *   programme its own. A new cohort starting after it is refused, and so is a
 *   learner joining after it. Learners already enrolled are not affected:
 *   a study unit made live later still reaches them.
 * - **Registration end is not the enrolment cut-off.** Circular 1 puts each
 *   skills programme's last enrolment a year after its registration end, so
 *   refusing at registration end would be wrong. Past it, the platform warns.
 * - **A cohort finishing after the last date for achievement** is reported:
 *   its learners could not achieve the programme in time.
 *
 * Circulars are read from the Library's Regulator shelf; what they change is
 * shown on the programme with Apply, and applied only when somebody presses it,
 * with the circular named in the audit trail.
 */

export class ProgrammeDatesError extends Error {
  constructor(
    message: string,
    readonly reason: "not_found" | "invalid",
  ) {
    super(message);
    this.name = "ProgrammeDatesError";
  }
}

const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const asDate = (value: string) => new Date(`${value}T00:00:00Z`);

/**
 * Why nobody can be enrolled on this programme on `on` (`yyyy-mm-dd`), or
 * null if they can.
 */
export function enrolmentClosedReason(
  programme: { title: string; lastEnrolmentDate: Date | null },
  on: string,
): string | null {
  const last = iso(programme.lastEnrolmentDate);
  if (!last || on <= last) return null;
  return `The QCTO's last date for enrolment on ${programme.title} was ${last}. No first-time learner may be enrolled after it. If a QCTO circular has extended it, apply the circular on the programme's page first.`;
}

/** A notice as a catalogue key and its values, so the page says it in the reader's language. */
export type DateNotice = {
  level: "warning" | "info";
  key: "enrolmentClosed" | "enrolmentCloses" | "registrationEnded" | "registrationEnds" | "cohortTooLate";
  values: Record<string, string>;
  cohortId?: string;
};

/** What to say about a programme's dates on its page, today. */
export function dateNotices(
  programme: { registrationEndDate: Date | null; lastEnrolmentDate: Date | null; lastAchievementDate: Date | null },
  running: { id: string; name: string; endDate: string | null }[],
  today: string,
): DateNotice[] {
  const notices: DateNotice[] = [];
  const end = iso(programme.registrationEndDate);
  const lastEnrolment = iso(programme.lastEnrolmentDate);
  const lastAchievement = iso(programme.lastAchievementDate);
  const soon = iso(new Date(asDate(today).getTime() + 180 * 86_400_000))!;

  if (lastEnrolment && today > lastEnrolment) {
    notices.push({ level: "warning", key: "enrolmentClosed", values: { date: lastEnrolment } });
  } else if (lastEnrolment && lastEnrolment <= soon) {
    notices.push({ level: "info", key: "enrolmentCloses", values: { date: lastEnrolment } });
  }
  if (end && today > end) {
    notices.push({ level: "warning", key: "registrationEnded", values: { date: end } });
  } else if (end && end <= soon) {
    notices.push({ level: "info", key: "registrationEnds", values: { date: end } });
  }
  if (lastAchievement) {
    for (const cohort of running) {
      if (cohort.endDate && cohort.endDate > lastAchievement) {
        notices.push({
          level: "warning",
          key: "cohortTooLate",
          cohortId: cohort.id,
          values: { cohort: cohort.name, end: cohort.endDate, date: lastAchievement },
        });
      }
    }
  }
  return notices;
}

export type CircularFinding = {
  documentId: string;
  circular: string;
  issuedOn: string | null;
  change: CircularChange;
  /** The fields the circular would set, with what is recorded now. Empty when it is already applied. */
  differences: { field: "registrationStartDate" | "registrationEndDate" | "lastEnrolmentDate" | "lastAchievementDate"; now: string | null; becomes: string }[];
};

type Readings = Map<string, ReturnType<typeof readCircular>>;
// Circulars do not change once loaded (a new edition is a new row), so each is
// read once per process.
const readings: Readings = new Map();

async function circularChanges(tx: TenantDatabase) {
  const documents = await tx
    .select({ id: regulatorDocuments.id, title: regulatorDocuments.title, issuedOn: regulatorDocuments.issuedOn, text: regulatorDocuments.searchText })
    .from(regulatorDocuments)
    .where(and(eq(regulatorDocuments.kind, "circular"), eq(regulatorDocuments.status, "current")));
  return documents.map((document) => {
    let reading = readings.get(document.id);
    if (!reading) {
      reading = readCircular(document.text ?? "");
      readings.set(document.id, reading);
    }
    return { document, reading };
  });
}

function findingsFor(
  programme: { saqaId: string | null; registrationStartDate: Date | null; registrationEndDate: Date | null; lastEnrolmentDate: Date | null; lastAchievementDate: Date | null },
  circulars: Awaited<ReturnType<typeof circularChanges>>,
): CircularFinding[] {
  const id = programme.saqaId?.trim().toUpperCase();
  if (!id) return [];
  const findings: CircularFinding[] = [];
  for (const { document, reading } of circulars) {
    for (const change of reading.changes) {
      if (change.id.toUpperCase() !== id) continue;
      const differences: CircularFinding["differences"] = [];
      const compare = (field: CircularFinding["differences"][number]["field"], becomes: string) => {
        const now = iso(programme[field]);
        if (now !== becomes) differences.push({ field, now, becomes });
      };
      if (change.kind === "registration_end") compare("registrationEndDate", change.registrationEnd);
      if (change.kind === "skills_programme_dates") {
        compare("registrationStartDate", change.registrationStart);
        compare("registrationEndDate", change.registrationEnd);
        compare("lastEnrolmentDate", change.lastEnrolment);
        compare("lastAchievementDate", change.lastAchievement);
      }
      findings.push({ documentId: document.id, circular: document.title, issuedOn: document.issuedOn, change, differences });
    }
  }
  // Latest circular first: where two disagree, the later one is the one in force.
  return findings.sort((a, b) => (b.issuedOn ?? "").localeCompare(a.issuedOn ?? ""));
}

/** The programme's dates, what to warn about and what the QCTO's circulars change. */
export async function programmeDates(session: AuthenticatedSession, qualificationId: string) {
  assertSessionCan(session, "qualification:manage");
  const today = new Date().toISOString().slice(0, 10);
  return withTenant(session.organisationId, async (tx) => {
    const [programme] = await tx.select().from(qualifications).where(eq(qualifications.id, qualificationId));
    if (!programme) throw new ProgrammeDatesError("No such programme.", "not_found");
    // Planned and running cohorts: a finished or cancelled one cannot be helped.
    const live = await tx
      .select({ id: cohorts.id, name: cohorts.name, endDate: cohorts.endDate })
      .from(cohorts)
      .where(and(eq(cohorts.qualificationId, qualificationId), inArray(cohorts.status, ["planned", "running"])));
    return {
      registrationStart: iso(programme.registrationStartDate),
      registrationEnd: iso(programme.registrationEndDate),
      lastEnrolment: iso(programme.lastEnrolmentDate),
      lastAchievement: iso(programme.lastAchievementDate),
      notices: dateNotices(programme, live, today),
      circulars: findingsFor(programme, await circularChanges(tx)),
    };
  });
}

/** Sets the programme's dates to what one circular says, recording which circular. */
export async function applyCircular(session: AuthenticatedSession, qualificationId: string, documentId: string) {
  assertSessionCan(session, "qualification:manage");
  return withTenant(session.organisationId, async (tx) => {
    const [programme] = await tx.select().from(qualifications).where(eq(qualifications.id, qualificationId));
    if (!programme) throw new ProgrammeDatesError("No such programme.", "not_found");
    const finding = findingsFor(programme, await circularChanges(tx)).find((one) => one.documentId === documentId);
    if (!finding) throw new ProgrammeDatesError("That circular does not name this programme.", "invalid");
    if (finding.differences.length === 0) return { changed: 0 };

    const set: Partial<Record<CircularFinding["differences"][number]["field"], Date>> = {};
    for (const difference of finding.differences) set[difference.field] = asDate(difference.becomes);
    await tx.update(qualifications).set({ ...set, updatedAt: new Date() }).where(eq(qualifications.id, qualificationId));
    await recordAudit(tx, {
      organisationId: session.organisationId,
      actorId: session.userId,
      action: "qualification.dates_from_circular",
      entityType: "qualification",
      entityId: qualificationId,
      before: Object.fromEntries(finding.differences.map((d) => [d.field, d.now])),
      after: { ...Object.fromEntries(finding.differences.map((d) => [d.field, d.becomes])), circular: finding.circular },
    });
    return { changed: finding.differences.length };
  });
}
