/**
 * The scheduled notification job.
 *
 *   npx tsx scripts/notify.mts sweep    look for what people should be told
 *   npx tsx scripts/notify.mts send     deliver whatever is queued
 *   npx tsx scripts/notify.mts          both, which is what cron runs
 *   npx tsx scripts/notify.mts check    confirm the relay accepts our login
 *
 * Both are safe to run repeatedly. The sweep deduplicates, and sending only
 * touches messages still pending.
 *
 * Suggested cron, once a mail server exists:
 *
 *   0 7 * * *    sweep and send, 07:00 SAST
 *   0 * * * *    send only, hourly, to clear anything raised during the day
 */
import { config } from "dotenv";

config({ path: ".env.local" });

const { pendingEmails, sweepAllTenants } = await import("../lib/notifications");
const { mailIsConfigured, verifyRelay } = await import("../lib/mail");
const { deliverQueued } = await import("../lib/outbox");
const { classRemindersAllTenants } = await import("../lib/classroom-reminders");
const { checklistSweepAllTenants } = await import("../lib/cohort-checklist");
const { releaseSweepAllTenants } = await import("../lib/summative-release");
const { sendToAllRecordStores } = await import("../lib/record-store");

const mode = process.argv[2] ?? "both";

function log(message: string) {
  console.log(`${new Date().toISOString()}  ${message}`);
}

async function sweep() {
  log("Looking for overdue and upcoming training...");
  const results = await sweepAllTenants();

  for (const { tenant, result } of results) {
    const total =
      result.dueSoon +
      result.overdue +
      result.awaitingAssessor +
      result.awaitingModerator +
      result.sessionsAnnounced;

    if (total === 0) {
      log(`  ${tenant}: nothing to raise.`);
      continue;
    }

    log(
      `  ${tenant}: ${result.overdue} overdue, ${result.dueSoon} due soon, ` +
        `${result.awaitingAssessor} assessor reminders, ` +
        `${result.awaitingModerator} moderator reminders, ` +
        `${result.sessionsAnnounced} session announcements considered.`,
    );
  }

  // Classes in the LMS classroom (D41). Also run every five minutes through
  // POST /api/classroom/tick, for the reminder fifteen minutes before.
  for (const { tenant, result } of await classRemindersAllTenants()) {
    log(`  ${tenant}: ${result.announced} class announcements, ${result.reminded} class reminders.`);
  }

  // Cohort contacts: what is outstanding on their checklist, and removal at
  // the end of the cohort (D130).
  for (const { tenant, result } of await checklistSweepAllTenants()) {
    log(`  ${tenant}: ${result.reminded} checklist reminders, ${result.linksResent} links sent again, ${result.removed} contacts removed.`);
  }

  // Summative results released after internal moderation, with the feedback form (D136).
  for (const { tenant, result } of await releaseSweepAllTenants()) {
    if (result.released || result.waiting) log(`  ${tenant}: ${result.released} summative results released, ${result.waiting} still in moderation.`);
  }
}

async function send() {
  const queued = await pendingEmails();

  if (queued.length === 0) {
    log("Outbox empty.");
    return;
  }

  if (!mailIsConfigured()) {
    // Deliberately not an error. The messages are recorded and will go out
    // when a mail server exists; saying so plainly beats a stack trace on
    // every scheduled run.
    log(
      `${queued.length} email${queued.length === 1 ? "" : "s"} waiting, but no mail server is configured.`,
    );
    log("They stay queued. Set MAIL_HOST and MAIL_FROM to start sending.");
    return;
  }

  const { sent, failed } = await deliverQueued(queued);
  log(`Sent ${sent}, failed ${failed}.`);
}

/**
 * Learning records to each provider's own record store (job sheet D6), in the
 * hourly run so a record reaches the store within the hour of happening.
 * A store that fails is reported and tried again next hour; it never stops
 * the mail above.
 */
async function sendRecords() {
  const results = await sendToAllRecordStores();
  for (const { organisationId, result } of results) {
    if (!result) continue;
    log(
      `  Records for ${organisationId}: ${result.sent} sent, ${result.alreadyHeld} already held` +
        (result.error ? `. Stopped: ${result.error}` : "."),
    );
  }
}

if (mode === "check") {
  // "Can we log in to the relay" and "did that message arrive" are different
  // questions. Being able to answer the first on its own turns a misconfigured
  // relay from a mystery into a one-line check.
  if (!mailIsConfigured()) {
    log("No mail server configured. Set MAIL_HOST and MAIL_FROM in .env.");
    process.exit(1);
  }

  log(`Connecting to ${process.env.MAIL_HOST}:${process.env.MAIL_PORT ?? 587}...`);
  const result = await verifyRelay();

  if (result.ok) {
    log(`Relay accepted the credentials. Mail will be sent as ${process.env.MAIL_FROM}.`);
    process.exit(0);
  }

  log(`Relay refused: ${result.error}`);
  process.exit(1);
} else if (mode === "sweep") {
  await sweep();
} else if (mode === "send") {
  await send();
  await sendRecords();
} else {
  await sweep();
  await send();
  await sendRecords();
}

process.exit(0);
