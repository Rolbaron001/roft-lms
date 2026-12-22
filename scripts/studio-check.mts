/**
 * Runs the Studio's own check on a programme, asking the AI nothing (22
 * December 2026: criteria the first reading of a curriculum missed). The
 * page's own check does the same; this is for the platform operator after a
 * change to how the documents are read.
 *
 *   npx tsx scripts/studio-check.mts <project id> [<project id> ...]
 *
 * Not while the programme is being written: that build checks for itself.
 */
import { config } from "dotenv";
import { eq } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope } = await import("../db/client");
const { studioProjects } = await import("../db/schema");
const { checkAsOperator } = await import("../lib/studio/projects");

const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!ids.length) {
  console.error("Give one or more project ids.");
  process.exit(1);
}

for (const id of ids) {
  const [project] = await withPlatformScope("finding which provider a Studio programme belongs to, to check it", (tx) => tx.select({ organisationId: studioProjects.organisationId, saqaId: studioProjects.saqaId }).from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
  if (!project) {
    console.log(`${id}: not found.`);
    continue;
  }
  try {
    const check = await checkAsOperator(project.organisationId, id);
    console.log(`${project.saqaId}:`);
    for (const [title, lines] of [["Corrected", check.corrected], ["To check", check.warnings], ["Stops the build", check.blocking]] as const) for (const line of lines) console.log(`  ${title}: ${line}`);
    for (const w of check.written) console.log(`  ${w.kind}: ${w.done} of ${w.total}`);
  } catch (err) {
    console.log(`${project.saqaId}: ${(err as Error).message}`);
  }
}
process.exit(0);
