/**
 * Makes a Studio programme's documents again from what it already holds,
 * asking the AI nothing (job sheet D155, 22 December 2026: every document in
 * the Learning Material style). The page's "Put the documents together" does
 * the same, but needs the person's AI extension switched on.
 *
 *   npx tsx scripts/studio-rebuild-documents.mts <project id> [<project id> ...]
 *
 * Nothing is replaced unless every document can be made; a document corrected
 * by hand is kept; a programme approved for the LMS is left alone. On the
 * server, run it as the app's user (-u 1001:1001), since it writes to storage.
 */
import { config } from "dotenv";
import { eq } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope } = await import("../db/client");
const { studioProjects } = await import("../db/schema");
const { rebuildDocuments } = await import("../lib/studio/projects");

const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!ids.length) {
  console.error("Give one or more project ids.");
  process.exit(1);
}

for (const id of ids) {
  const [project] = await withPlatformScope("finding which provider a Studio programme belongs to, to make its documents again", (tx) => tx.select({ organisationId: studioProjects.organisationId, saqaId: studioProjects.saqaId }).from(studioProjects).where(eq(studioProjects.id, id)).limit(1));
  if (!project) {
    console.log(`${id}: not found.`);
    continue;
  }
  try {
    const result = await rebuildDocuments(project.organisationId, id);
    if (result.notBuilt.length) console.log(`${project.saqaId}: left as it was; not every document could be made without the AI:\n  ${result.notBuilt.slice(0, 5).join("\n  ")}`);
    else console.log(`${project.saqaId}: ${result.files} documents made again${result.kept ? `; ${result.kept} corrected by hand, kept` : ""}.`);
  } catch (err) {
    console.log(`${project.saqaId}: ${(err as Error).message}`);
  }
}
process.exit(0);
