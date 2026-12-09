import Link from "next/link";
import { pageLocale, requireSession, requireTenant } from "@/lib/request";
import { redirect } from "next/navigation";
import { myBoards } from "@/lib/discussions";
import { isGuest } from "@/lib/guest";
import { AppShell, Card } from "@/components/app-shell";

/**
 * Every discussion board a person may read: a learner's courses, and the
 * programmes a member of staff is named on (job sheet D30, 14 October 2026).
 */
export default async function DiscussionsPage() {
  const tenant = await requireTenant();
  const session = await requireSession();
  // A Guest is kept from discussion boards (Heidi, D51); each board refuses
  // anyone not on its course, and this list refuses a Guest outright.
  if (isGuest(session)) redirect("/not-permitted");
  const { t, day } = await pageLocale();
  const boards = await myBoards(session);

  // Grouped under their programmes (D110, meeting of 8 December 2026): a
  // programme's study units read as one list in teaching order, rather than
  // a long run of unit titles whose programme is not obvious. Programmes in
  // alphabetical order; courses outside a programme last.
  const groups = new Map<string, { title: string | null; boards: typeof boards }>();
  for (const board of boards) {
    const key = board.programmeId ?? "";
    if (!groups.has(key)) groups.set(key, { title: board.programme, boards: [] });
    groups.get(key)!.boards.push(board);
  }
  const ordered = [...groups.values()]
    .map((group) => ({
      ...group,
      boards: [...group.boards].sort(
        (a, b) => (a.unitOrder ?? 0) - (b.unitOrder ?? 0) || a.title.localeCompare(b.title),
      ),
    }))
    .sort((a, b) => (a.title === null ? 1 : b.title === null ? -1 : a.title.localeCompare(b.title)));

  return (
    <AppShell tenant={tenant} session={session}>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{t("discuss.boards")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("discuss.boardsIntro")}</p>
      </div>
      {boards.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--muted)]">{t("discuss.noBoards")}</p>
        </Card>
      ) : (
        <div className="space-y-6">
        {ordered.map((group) => (
        <section key={group.title ?? "other"}>
          {group.title || ordered.length > 1 ? (
            <h2 className="mb-2 text-sm font-semibold">{group.title ?? t("discuss.otherCourses")}</h2>
          ) : null}
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {group.boards.map((board) => (
            <li key={board.courseId}>
              <Link href={`/discussions/${board.courseId}`} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 hover:bg-[var(--border)]/20">
                <span className="font-medium">{board.title}</span>
                <span className="text-xs text-[var(--muted)]">
                  {board.threads === 0
                    ? t("discuss.none")
                    : board.threads === 1
                      ? t("discuss.oneThread")
                      : t("discuss.threads", { count: board.threads })}
                  {board.lastPostAt ? ` · ${t("discuss.latest", { date: day(board.lastPostAt, { short: true }) })}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        </section>
        ))}
        </div>
      )}
    </AppShell>
  );
}
