"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useDay, useT } from "@/components/i18n";
import { maybe } from "@/lib/i18n/maybe";
import { Guide } from "@/components/ui";
import type { CohortPlan, PlanStep } from "@/lib/cohort-plan";
import { scheduleSessionAction, setStepDatesAction, type CohortActionState } from "../../actions";
import { StepEditor } from "./step-editor";

const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const monthOf = (date: string) => `${date.slice(0, 7)}-01`;
const nextMonth = (month: string, by: number) => {
  const [year, number] = month.split("-").map(Number);
  const moved = new Date(Date.UTC(year, number - 1 + by, 1));
  return moved.toISOString().slice(0, 10);
};

/** The kinds of class a day can be given here: a walk-in is voluntary and added on the sessions page. */
const CLASS_KINDS = ["lecture", "induction", "revision", "summative", "mock_eisa", "workplace_induction"] as const;

type DayEvent =
  | { type: "class"; id: string; kind: string; title: string | null; startTime: string | null; status: string }
  | { type: "opens" | "due" | "summative"; step: PlanStep };

/**
 * The cohort's one calendar (job sheet D75, testing session of 1 December
 * 2026). Heidi and Roland had the dates, the class sessions and the releases
 * on separate pages; both asked for one calendar that opens on the cohort's
 * start, where you select a date and say what happens on it: a class, a study
 * unit's material opening, a workbook handed out or due, a summative, an
 * induction or a mock EISA.
 *
 * Everything on it is what the platform already holds; nothing here is a
 * second copy. Adding a class schedules a real session (with its register and
 * notices); putting an item on a day sets that item's own dates. "Plan it for
 * me" above fills it as a draft from the qualification.
 */
export function PlanCalendar({
  plan,
  canManage,
  canSchedule,
  locale,
  selected,
  onSelect,
}: {
  plan: CohortPlan;
  canManage: boolean;
  canSchedule: boolean;
  locale: string;
  selected: string | null;
  onSelect: (date: string) => void;
}) {
  const t = useT();
  const { day: writeDay } = useDay();
  const [month, setMonth] = useState(monthOf(selected ?? plan.cohort.startDate));
  const [editing, setEditing] = useState<string | null>(null);

  // Every dated thing, by day.
  const byDay = useMemo(() => {
    const map = new Map<string, DayEvent[]>();
    const add = (date: string | null, event: DayEvent) => {
      if (!date) return;
      map.set(date, [...(map.get(date) ?? []), event]);
    };
    for (const row of plan.sessions) add(row.date, { type: "class", id: row.id, kind: row.kind, title: row.title, startTime: row.startTime, status: row.status });
    for (const step of plan.steps) {
      if (step.category === "summative") {
        add(step.opens, { type: "summative", step });
        if (step.due && step.due !== step.opens) add(step.due, { type: "due", step });
      } else {
        add(step.opens, { type: "opens", step });
        add(step.due, { type: "due", step });
      }
    }
    // Classes first, in time order; then the items.
    const time = (event: DayEvent) => (event.type === "class" ? `0${event.startTime ?? "99"}` : "1");
    for (const [date, events] of map) map.set(date, [...events].sort((a, b) => time(a).localeCompare(time(b))));
    return map;
  }, [plan]);

  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  // Monday first. 1 January 2024 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, index) => weekday.format(new Date(Date.UTC(2024, 0, 1 + index))));
  const firstWeekday = (new Date(month).getUTCDay() + 6) % 7;
  const gridStart = shift(month, -firstWeekday);
  const following = nextMonth(month, 1);
  const cellCount = Math.ceil((firstWeekday + Math.round((Date.parse(following) - Date.parse(month)) / 86_400_000)) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, index) => shift(gridStart, index));
  const today = new Date().toISOString().slice(0, 10);

  const label = (event: DayEvent) =>
    event.type === "class"
      ? `${event.title ?? maybe(t, `session.kind.${event.kind}`) ?? event.kind}${event.startTime ? ` ${event.startTime.slice(0, 5)}` : ""}`
      : event.type === "opens"
        ? t("planner.chipOpens", { item: `${event.step.unitCode} ${event.step.label}`.trim() })
        : event.type === "due"
          ? event.step.category === "summative"
            ? t("calendar.closes", { item: `${event.step.unitCode} ${event.step.label}`.trim() })
            : t("planner.chipDue", { item: `${event.step.unitCode} ${event.step.label}`.trim() })
          : t("calendar.sitting", { item: `${event.step.unitCode} ${event.step.label}`.trim() });
  const tone = (event: DayEvent) =>
    event.type === "class"
      ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
      : event.type === "opens"
        ? "bg-[#e3f1ea] text-[#1f5c3f]"
        : event.type === "due"
          ? "bg-[#fbefd9] text-[#7a4f10]"
          : "bg-[#efe2ec] text-[#5d2b50]";
  const dot = (event: DayEvent) =>
    event.type === "class" ? "bg-[var(--brand-primary)]" : event.type === "opens" ? "bg-[#2f7d57]" : event.type === "due" ? "bg-[#b7791f]" : "bg-[#7a3d68]";

  const dayEvents = selected ? (byDay.get(selected) ?? []) : [];
  const editingStep = plan.steps.find((step) => step.id === editing) ?? null;

  return (
    <section className="min-w-0 flex-[999_1_640px] space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{monthName}</h2>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t("calendar.previous")} onClick={() => setMonth(nextMonth(month, -1))} className="h-10 w-10 rounded-md border border-[var(--border)]">
            ‹
          </button>
          <button type="button" onClick={() => setMonth(monthOf(plan.cohort.startDate))} className="h-10 rounded-md border border-[var(--border)] px-3 text-sm">
            {t("calendar.toStart")}
          </button>
          <button type="button" aria-label={t("calendar.next")} onClick={() => setMonth(nextMonth(month, 1))} className="h-10 w-10 rounded-md border border-[var(--border)]">
            ›
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--brand-primary)]" />{t("calendar.legendClass")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#2f7d57]" />{t("planner.legendOpens")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#b7791f]" />{t("planner.legendDue")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#7a3d68]" />{t("planner.legendSummative")}</span>
      </div>

      <Guide label={t("guide.how")} points={[t("calendar.guide.1"), t("calendar.guide.2"), t("calendar.guide.3")]} />

      <div role="grid" aria-label={monthName} className="grid grid-cols-7 overflow-hidden rounded-lg border border-[var(--border)] text-xs">
        {weekdays.map((name) => (
          <div key={name} role="columnheader" className="border-b border-[var(--border)] bg-[var(--background)] px-1 py-1.5 text-center font-semibold text-[var(--muted)]">
            {name}
          </div>
        ))}
        {cells.map((date, index) => {
          const events = byDay.get(date) ?? [];
          const inMonth = date >= month && date < following;
          const isStart = date === plan.cohort.startDate;
          const isSelected = date === selected;
          return (
            <button
              key={date}
              type="button"
              role="gridcell"
              aria-selected={isSelected}
              aria-label={`${writeDay(date, { weekday: true })}${events.length ? `, ${events.map(label).join(", ")}` : ""}`}
              onClick={() => {
                onSelect(date);
                setEditing(null);
              }}
              className={`flex min-h-16 flex-col items-stretch gap-0.5 p-1 text-left align-top sm:min-h-24 ${index % 7 !== 6 ? "border-r" : ""} ${
                index < cells.length - 7 ? "border-b" : ""
              } border-[var(--border)] ${inMonth ? "" : "bg-[var(--background)] text-[var(--muted)]"} ${
                isSelected ? "outline outline-2 -outline-offset-2 outline-[var(--brand-accent)]" : "hover:bg-[var(--border)]/30"
              }`}
            >
              <span className="flex items-center justify-between gap-1">
                <span className={`tabular-nums ${date === today ? "rounded-full bg-[var(--brand-primary)] px-1.5 text-white" : ""}`}>{Number(date.slice(8))}</span>
                {isStart ? <span className="rounded bg-[var(--brand-accent)] px-1 text-[10px] font-semibold text-white">{t("calendar.start")}</span> : null}
              </span>
              {/* Words on a wide screen; coloured dots on a phone, with the day's list below. */}
              <span className="hidden flex-col gap-0.5 sm:flex">
                {events.slice(0, 3).map((event, at) => (
                  <span key={at} className={`truncate rounded px-1 py-0.5 ${tone(event)}`}>
                    {label(event)}
                  </span>
                ))}
                {events.length > 3 ? <span className="text-[var(--muted)]">{t("calendar.more", { count: events.length - 3 })}</span> : null}
              </span>
              <span className="flex flex-wrap gap-0.5 sm:hidden">
                {events.map((event, at) => (
                  <span key={at} className={`h-1.5 w-1.5 rounded-full ${dot(event)}`} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {/* The selected day: what is on it, and what can be added. */}
      {selected ? (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4">
          <p className="font-semibold">{writeDay(selected, { weekday: true })}</p>
          {dayEvents.length === 0 ? <p className="text-sm text-[var(--muted)]">{t("calendar.nothing")}</p> : null}
          <ul className="space-y-1.5 text-sm">
            {dayEvents.map((event, at) => (
              <li key={at} className="flex flex-wrap items-center justify-between gap-2">
                <span className={`rounded px-2 py-0.5 ${tone(event)}`}>{label(event)}</span>
                {event.type === "class" ? (
                  <Link href={`/cohorts/${plan.cohort.id}/sessions/${event.id}`} className="text-xs underline underline-offset-2">
                    {event.status === "held" ? t("calendar.openRegister") : t("calendar.openClass")}
                  </Link>
                ) : canManage ? (
                  <button type="button" onClick={() => setEditing(editing === event.step.id ? null : event.step.id)} className="text-xs underline underline-offset-2">
                    {t("calendar.change")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {editingStep ? <StepEditor key={editingStep.id} cohortId={plan.cohort.id} step={editingStep} onDone={() => setEditing(null)} /> : null}

          {canSchedule || canManage ? (
            <div className="space-y-3 border-t border-[var(--border)] pt-3">
              <p className="text-sm font-semibold">{t("calendar.addHeading")}</p>
              <div className="grid gap-3 lg:grid-cols-2">
                {canSchedule ? <AddClass key={`class-${selected}`} cohortId={plan.cohort.id} date={selected} /> : null}
                {canManage && plan.steps.length > 0 ? <PlaceItem key={`item-${selected}`} plan={plan} date={selected} /> : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-[var(--muted)]">{t("calendar.pickDay")}</p>
      )}
    </section>
  );
}

/** A class on the selected day: a real session, with its register and notices. */
function AddClass({ cohortId, date }: { cohortId: string; date: string }) {
  const t = useT();
  const [state, act, pending] = useActionState<CohortActionState, FormData>(scheduleSessionAction, {});
  const input = "h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-sm";
  return (
    <form action={act} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
      <p className="font-medium">{t("calendar.addClass")}</p>
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="scheduledDate" value={date} />
      <label className="flex flex-col gap-1 text-xs">
        {t("calendar.kind")}
        <select name="kind" defaultValue="lecture" className={input}>
          {CLASS_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`session.kind.${kind}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-col gap-1 text-xs">
          {t("calendar.starts")}
          <input type="time" name="startTime" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t("calendar.ends")}
          <input type="time" name="endTime" className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs">
        {t("calendar.titleOptional")}
        <input name="title" className={input} />
      </label>
      <p className="text-xs text-[var(--muted)]">{t("calendar.classNote")}</p>
      <button type="submit" disabled={pending} className="h-10 rounded-md px-3 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--brand-primary)" }}>
        {t("calendar.addClassButton")}
      </button>
      {state.error ? <p role="alert" className="text-xs text-[var(--danger)]">{state.error}</p> : null}
      {state.done ? <p className="text-xs text-[var(--success)]">{state.done}</p> : null}
    </form>
  );
}

/** An item of the programme put on the selected day: it opens, or is due, then. */
function PlaceItem({ plan, date }: { plan: CohortPlan; date: string }) {
  const t = useT();
  const [state, act, pending] = useActionState<CohortActionState, FormData>(setStepDatesAction, {});
  const [stepId, setStepId] = useState(plan.steps.find((step) => !step.opens)?.id ?? plan.steps[0].id);
  const [what, setWhat] = useState<"opens" | "due">("opens");
  const step = plan.steps.find((one) => one.id === stepId) ?? plan.steps[0];
  const canBeDue = step.category === "workbook" || step.category === "summative";
  const when = canBeDue ? what : "opens";
  const input = "h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-sm";
  return (
    <form action={act} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
      <p className="font-medium">{t("calendar.addItem")}</p>
      <input type="hidden" name="cohortId" value={plan.cohort.id} />
      <input type="hidden" name="stepId" value={step.id} />
      {/* The item keeps its other date; only the one chosen moves to this day. */}
      <input type="hidden" name="opens" value={when === "opens" ? date : (step.opens ?? "")} />
      <input type="hidden" name="due" value={when === "due" ? date : (step.due ?? "")} />
      <label className="flex flex-col gap-1 text-xs">
        {t("calendar.item")}
        <select value={stepId} onChange={(event) => setStepId(event.target.value)} className={input}>
          {plan.units.map((unit) => (
            <optgroup key={unit.code || unit.title} label={`${unit.code} ${unit.title}`.trim()}>
              {plan.steps
                .filter((one) => one.unitCode === unit.code)
                .map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.label}
                    {one.opens ? "" : ` (${t("calendar.undated")})`}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {canBeDue ? (
        <fieldset className="flex flex-wrap gap-3 text-xs">
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={what === "opens"} onChange={() => setWhat("opens")} />
            {step.category === "summative" ? t("calendar.sitHere") : t("calendar.opensHere")}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={what === "due"} onChange={() => setWhat("due")} />
            {step.category === "summative" ? t("calendar.closesHere") : t("calendar.dueHere")}
          </label>
        </fieldset>
      ) : (
        <p className="text-xs text-[var(--muted)]">{t("calendar.opensHere")}</p>
      )}
      <button type="submit" disabled={pending} className="h-10 rounded-md px-3 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "var(--brand-primary)" }}>
        {t("calendar.addItemButton")}
      </button>
      {state.error ? <p role="alert" className="text-xs text-[var(--danger)]">{state.error}</p> : null}
      {state.done ? <p className="text-xs text-[var(--success)]">{state.done}</p> : null}
    </form>
  );
}
