/**
 * The Studio's token clock (Roland, 23 December 2026: "A timer/clock should
 * note the time that tokens reset and then automatically restart a stalled
 * process once this time is reached").
 *
 * An AI subscription answers its limit with the time it opens again, in its
 * own words: "You've hit your 5-hour limit · resets 3:40pm (UTC)" (every one
 * of live's own refusals to 23 December 2026 has that form). This reads the
 * time out of the words. Where they give none that can be read, the Studio
 * tries again in an hour rather than wait for a person.
 *
 * Imports nothing, so the page can use it.
 */

const MINUTE = 60_000;
/** The clock starts a little after the reset, not on the second. */
export const MARGIN = 2 * MINUTE;
export const RETRY_UNKNOWN = 60 * MINUTE;
/** After the service itself failed repeatedly (not a limit): a pause, then another try. */
export const RETRY_FAULT = 15 * MINUTE;

const LIMIT = /usage limit|session limit|weekly limit|\d-hour limit|hit your [^.]{0,30}limit|rate limit|limit reached|out of [^.]{0,20}usage|quota|resets? (at )?\d|RESOURCE_EXHAUSTED|\b429\b/i;

/** The subscription's allowance is used up, as opposed to anything having gone wrong. */
export const isLimit = (message: string): boolean => LIMIT.test(message);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** How far a named time zone is ahead of UTC at a moment, in minutes; 0 when the name is not known. */
function offsetOf(zone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(at);
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute")) - Math.floor(at.getTime() / MINUTE) * MINUTE) / MINUTE);
  } catch {
    return 0;
  }
}

/** When the message says the allowance opens again, or null where it does not say so readably. */
export function resetTime(message: string, now: Date = new Date()): Date | null {
  const sane = (d: Date) => (d.getTime() > now.getTime() - 10 * MINUTE && d.getTime() < now.getTime() + 9 * 24 * 60 * MINUTE ? d : null);
  // An older form: "Claude AI usage limit reached|1766505600".
  const epoch = /\|\s*(\d{10})\b/.exec(message);
  if (epoch) return sane(new Date(Number(epoch[1]) * 1000));
  const after = /(?:resets?|try again|available again|retry)\s*(.*)/i.exec(message)?.[1] ?? "";
  if (!after) return null;
  const span = /^(?:after|in)\s+(?:(\d+)\s*(?:h|hours?)\b)?[\s,]*(?:(\d+)\s*(?:m|min|minutes?)\b)?/i.exec(after);
  if (span && (span[1] || span[2])) return sane(new Date(now.getTime() + (Number(span[1] ?? 0) * 60 + Number(span[2] ?? 0)) * MINUTE));
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(after) ?? /\b(\d{1,2}):(\d{2})\b/.exec(after);
  if (!time) return null;
  let hour = Number(time[1]) % (time[3] ? 12 : 24);
  if (/pm/i.test(time[3] ?? "")) hour += 12;
  const minute = Number(time[2] ?? 0);
  const zone = /\(([A-Za-z_]+(?:\/[A-Za-z_]+)*)\)/.exec(after)?.[1] ?? "UTC";
  const offset = offsetOf(zone, now);
  const local = new Date(now.getTime() + offset * MINUTE);
  const at = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day, hour, minute) - offset * MINUTE);
  const [y, m, d] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()];
  const dated = /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})\b(?!\s*(?::|am|pm))/i.exec(after);
  const month = dated ? MONTHS.indexOf(dated[1].toLowerCase()) : -1;
  if (dated && month >= 0) {
    const thisYear = at(y, month, Number(dated[2]));
    return sane(thisYear.getTime() < now.getTime() - 24 * 60 * MINUTE ? at(y + 1, month, Number(dated[2])) : thisYear);
  }
  const weekday = DAYS.findIndex((name) => new RegExp(`\\b${name}[a-z]*\\b`, "i").test(after));
  if (weekday >= 0) {
    const ahead = (weekday - local.getUTCDay() + 7) % 7;
    const that = at(y, m, d + ahead);
    return sane(that.getTime() <= now.getTime() ? at(y, m, d + ahead + 7) : that);
  }
  const today = at(y, m, d);
  // A reset a few minutes past is now; further past is tomorrow's.
  return sane(today.getTime() < now.getTime() - 10 * MINUTE ? at(y, m, d + 1) : today);
}

/** When to carry on after a limit: the time the message gives and a margin, or an hour from now. */
export function resumeAfter(message: string, now: Date = new Date()): Date {
  const reset = resetTime(message, now);
  return reset ? new Date(Math.max(reset.getTime(), now.getTime()) + MARGIN) : new Date(now.getTime() + RETRY_UNKNOWN);
}

/**
 * How long a piece usually takes, in seconds, by the first letters of its key:
 * the averages of live's own requests to 23 December 2026. The design (`ld`)
 * reads the web, so it is an estimate until it has a record.
 */
export const USUAL_SECONDS: Record<string, number> = { wb: 350, sa: 570, hb: 75, fp: 140, ho: 115, rl: 60, ld: 300, mock: 430, fisa: 430 };

/** The working time left for the pieces still to write, two at a time, in minutes. */
export function minutesLeft(keys: string[], usual: Record<string, number> = USUAL_SECONDS): number {
  const seconds = keys.reduce((a, key) => a + (usual[/^[a-z]+/.exec(key)?.[0] ?? ""] ?? 120), 0);
  return Math.ceil(seconds / 2 / 60);
}
