import type { MessageKey, Translate } from "./i18n";
import type { AdminDashboard } from "./dashboard";
import type { DashTile, RoleDashboard } from "./dashboard-kit";

/**
 * Each role's daily round, step by step (job sheet D77). Roland, 2 December
 * 2026: users must be guided through the system, daily routine tasks
 * included, and told what to do and what has been done.
 *
 * A round is the role's usual day in its usual order: an assessor answers what
 * moderation referred back, then assesses summatives, then marks workbooks,
 * then arranges orals. Each step is worked out from the same figures the
 * role's dashboard already counts, so a step is done when nothing is waiting
 * at it, not when somebody ticks it. The words are the catalogue's; the step
 * carries the address of the work, as every dashboard item does.
 *
 * Imports only types, so it costs nothing to call from a page that already
 * has the dashboard.
 */

export type RoundStep = {
  key: string;
  title: string;
  /** Nothing waiting at this step. */
  done: boolean;
  /** What is true now, in figures. */
  state: string;
  href: string;
  /** What the button says. */
  action: string;
  hint?: string;
};

export type DailyRound = { role: string; label: string; steps: RoundStep[] };

/** `clear`: what a done step says, where "Nothing waiting" would not read. */
type Plan = { key: string; title: MessageKey; home: string; clear?: MessageKey; when?: (permissions: readonly string[]) => boolean }[];

const has = (permission: string) => (permissions: readonly string[]) => permissions.includes(permission);

/**
 * The rounds, in the order the work is done. `key` is the dashboard tile that
 * counts the step's work; `home` is where the work lives when nothing waits.
 */
const PLANS: Record<string, Plan> = {
  instructor: [
    { key: "sessionsToday", title: "round.instructor.sessionsToday", home: "/cohorts", clear: "round.noClass" },
    { key: "registers", title: "round.instructor.registers", home: "/cohorts" },
    // A facilitator who also assesses has the workbooks on their assessor's round.
    { key: "workbooks", title: "round.instructor.workbooks", home: "/#workbooks", when: (permissions) => !permissions.includes("assessment:assess") },
    { key: "risk", title: "round.instructor.risk", home: "/#follow-up" },
  ],
  assessor: [
    { key: "referred", title: "round.assessor.referred", home: "/#referred" },
    { key: "summatives", title: "round.assessor.summatives", home: "/assess" },
    { key: "workbooksToMark", title: "round.assessor.workbooksToMark", home: "/assess" },
    { key: "orals", title: "round.assessor.orals", home: "/reassessments", when: has("enrolment:read_all") },
  ],
  moderator: [
    { key: "sampled", title: "round.moderator.sampled", home: "/moderate" },
    { key: "papers", title: "round.moderator.papers", home: "/fisa" },
    { key: "appealsResult", title: "round.moderator.appealsResult", home: "/appeals", when: has("appeal:manage") },
  ],
  // Three more roles given the mascot's round (D137, 16 December 2026). The
  // external verifier keeps the dashboard alone: its items are standing
  // access rather than work waiting, so a round would never read as done.
  skills_development_facilitator: [
    { key: "leisa", title: "round.sdf.leisa", home: "/statutory/notify" },
    { key: "statutoryGaps", title: "round.sdf.gaps", home: "/statutory" },
    { key: "noInduction", title: "round.sdf.induction", home: "/statutory/notify" },
  ],
  workplace_coach: [
    { key: "toSign", title: "round.coach.sign", home: "/workplace" },
    { key: "returned", title: "round.coach.returned", home: "/workplace" },
  ],
  line_manager: [
    { key: "overdueTraining", title: "round.manager.overdue", home: "/reports#overdue" },
    { key: "single", title: "round.manager.single", home: "/reports#coverage" },
  ],
  learner: [
    { key: "classToday", title: "round.learner.classToday", home: "/", clear: "round.noClass" },
    { key: "documents", title: "round.learner.documents", home: "/enrolment-form" },
    { key: "dueSoon", title: "round.learner.dueSoon", home: "/#due-next" },
    // Open work with no date this week (D137), so the round never reads as done while there is some.
    { key: "continue", title: "round.learner.continue", home: "/#journey" },
    { key: "feedbackBack", title: "round.learner.feedbackBack", home: "/#results" },
    { key: "forms", title: "round.learner.forms", home: "/" },
  ],
};

/** "3 summatives to assess": the count and the tile's own label, run together. */
function waiting(t: Translate, tile: DashTile): string {
  const label = tile.label.charAt(0).toLowerCase() + tile.label.slice(1);
  return t("round.waiting", { count: tile.count, label });
}

/**
 * A role's round from its dashboard. Null for a role without a planned round
 * (the coach, the line manager and the others keep their dashboard alone).
 */
export function roundFromDashboard(
  part: RoleDashboard,
  t: Translate,
  label: string,
  permissions: readonly string[],
): DailyRound | null {
  const plan = PLANS[part.role];
  if (!plan) return null;
  const steps = plan
    .filter((step) => !step.when || step.when(permissions))
    .map((step): RoundStep => {
      const tile = part.tiles.find((one) => one.key === step.key);
      // A tile's "#section" points down the home page; from a work page it
      // would point nowhere, so the step goes to where its work lives.
      return tile
        ? { key: step.key, title: t(step.title), done: false, state: waiting(t, tile), href: tile.href.startsWith("#") ? step.home : tile.href, action: tile.open, hint: tile.detail || undefined }
        : { key: step.key, title: t(step.title), done: true, state: t(step.clear ?? "round.clear"), href: step.home, action: t("round.look") };
    });
  return steps.length ? { role: part.role, label, steps } : null;
}

const ADMIN: { key: AdminDashboard["urgent"][number]["key"] | "setup"; title: MessageKey; home: string }[] = [
  { key: "appeals", title: "round.admin.appeals", home: "/appeals" },
  { key: "leisa", title: "round.admin.leisa", home: "/statutory/notify" },
  { key: "setup", title: "round.admin.setup", home: "/cohorts" },
  { key: "registers", title: "round.admin.registers", home: "/cohorts" },
  { key: "toAssess", title: "round.admin.toAssess", home: "/cohorts" },
  { key: "toModerate", title: "round.admin.toModerate", home: "/cohorts" },
  { key: "logbooks", title: "round.admin.logbooks", home: "/workplace" },
];

/** The administrator's round, from the provider's dashboard. */
export function adminRound(data: AdminDashboard, t: Translate, label: string): DailyRound {
  const unfinished = [
    ...data.setup.map((row) => row.id),
    ...data.running.filter((row) => row.missingStep).map((row) => row.id),
  ];
  const steps = ADMIN.map((step): RoundStep => {
    if (step.key === "setup") {
      return unfinished.length
        ? {
            key: step.key,
            title: t(step.title),
            done: false,
            state: unfinished.length === 1 ? t("round.admin.setupOne") : t("round.admin.setupMany", { count: unfinished.length }),
            href: `/cohorts/${unfinished[0]}`,
            action: t("round.admin.setupOpen"),
          }
        : { key: step.key, title: t(step.title), done: true, state: t("round.clear"), href: step.home, action: t("round.look") };
    }
    const item = data.urgent.find((row) => row.key === step.key);
    if (!item) return { key: step.key, title: t(step.title), done: true, state: t("round.clear"), href: step.home, action: t("round.look") };
    const words = item.count === 1 ? t(`dash.urgent.${item.key}.one`) : t(`dash.urgent.${item.key}.many`);
    return {
      key: step.key,
      title: t(step.title),
      done: false,
      state: t("round.waiting", { count: item.count, label: words.charAt(0).toLowerCase() + words.slice(1) }),
      href: item.href,
      action: t("round.open"),
    };
  });
  return { role: "tenant_admin", label, steps };
}

/** The first step with something waiting, across the rounds in order. */
export function nextInRounds(rounds: DailyRound[]): RoundStep | null {
  for (const round of rounds) {
    const next = round.steps.find((step) => !step.done);
    if (next) return next;
  }
  return null;
}
