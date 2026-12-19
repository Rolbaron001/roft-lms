/**
 * Reads a Studio programme's module credits and levels again from the
 * curriculum text it already holds, and corrects them (job sheet D147).
 *
 *   npx tsx scripts/studio-refresh-credits.mts <project id>           shows what would change
 *   npx tsx scripts/studio-refresh-credits.mts <project id> --apply   changes it
 *
 * 19 December 2026: 97154 Occupational Trainer was read with 0 credits on
 * every module but the last of each kind, which took the kind's total. The
 * reader is corrected (lib/curriculum-parse.ts, the structure table); this
 * puts the corrected figures on a programme read before the correction.
 * Nothing written by the AI is changed. "Build again (keeps what is written)"
 * then makes the documents again with the right credits, at no AI cost.
 */
import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope } = await import("../db/client");
const { studioProjects } = await import("../db/schema");
const { parseCurriculumText } = await import("../lib/curriculum-parse");

const id = process.argv[2];
const apply = process.argv.includes("--apply");
if (!id || id.startsWith("--")) {
  console.error("Give the project's id.");
  process.exit(1);
}

type Module = { code: string; credits: number | null; nqfLevel: number | null; component: string };
type Source = { modules: Module[]; totalCredits?: number | null; text?: { curriculum?: string } };

await withPlatformScope("correcting one Studio programme's module credits from its own curriculum text", async (tx) => {
  const [project] = await tx.select({ id: studioProjects.id, title: studioProjects.title, source: studioProjects.source }).from(studioProjects).where(eq(studioProjects.id, id));
  if (!project) throw new Error(`No Studio programme ${id}.`);
  const source = project.source as Source;
  const curriculum = source.text?.curriculum;
  if (!curriculum) throw new Error("This programme holds no curriculum text to read.");
  const parsed = parseCurriculumText(curriculum);
  const key = (code: string) => code.replace(/[\s\-]/g, "").toUpperCase().replace(/^.*?((?:KM|PM|WM)\d{2})$/, "$1");
  const read = new Map(parsed.modules.map((m) => [key(m.code), m]));
  const changes: string[] = [];
  const modules = source.modules.map((m) => {
    const fresh = read.get(key(m.code));
    if (!fresh || !fresh.credits || fresh.credits === m.credits) return m;
    changes.push(`${m.code}: ${m.credits ?? 0} -> ${fresh.credits} credits`);
    return { ...m, credits: fresh.credits, nqfLevel: m.nqfLevel || fresh.nqfLevel };
  });
  const total = modules.reduce((a, m) => a + (m.credits ?? 0), 0);
  console.log(`${project.title}`);
  console.log(changes.length ? changes.join("\n") : "Nothing to correct.");
  console.log(`Module credits now add up to ${total}; the programme states ${source.totalCredits ?? "no total"}.`);
  for (const note of parsed.notes.filter((n) => /structure table/.test(n))) console.log(`Note: ${note}`);
  if (!changes.length) return;
  if (!apply) {
    console.log("Nothing changed. Add --apply to correct it.");
    return;
  }
  await tx.update(studioProjects).set({ source: { ...source, modules } as typeof project.source, updatedAt: sql`now()` }).where(eq(studioProjects.id, id));
  console.log("Corrected.");
});
process.exit(0);
