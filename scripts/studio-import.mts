/**
 * Loads a programme built by scripts/studio-build.mts on another machine into
 * the programme studio of a deployment (job sheet D133).
 *
 *   npx tsx scripts/studio-import.mts <documents folder> <built folder> --email someone@example.org [--org slug]
 *
 * The documents folder holds the regulator's documents; the built folder is
 * the runner's output: the documents it built and its _studio folder of
 * answers. The project appears in the studio of the person named, built, with
 * its study units waiting for approval: the sign-off is still a person's, on
 * the screen. Written on 15 December 2026 so that 118706, built overnight on
 * Roland's machine, could be signed off by Heidi on live in the morning.
 */
import { config } from "dotenv";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { and, eq } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope, withTenant } = await import("../db/client");
const { users, organisations, studioProjects, studioFiles, studioAnswers } = await import("../db/schema");
const { readProgrammeSources } = await import("../lib/studio/sources");
const { buildStorageKey, deleteObject, putObject } = await import("../lib/storage");
const { recordAudit } = await import("../lib/audit");

const args = process.argv.slice(2);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const email = value("email")?.toLowerCase();
const orgSlug = value("org");
const [documentsDir, builtDir] = args.filter((a, i) => !a.startsWith("--") && !["--email", "--org", "--replace"].includes(args[i - 1] ?? ""));
if (!documentsDir || !builtDir || !email) {
  console.error("Usage: npx tsx scripts/studio-import.mts <documents folder> <built folder> --email someone@example.org [--org slug] [--replace project-id]");
  process.exit(1);
}

const matches = await withPlatformScope("loading a studio programme from the server", (tx) =>
  tx
    .select({ id: users.id, organisationId: users.organisationId, orgSlug: organisations.slug, studio: users.programmeStudio })
    .from(users)
    .innerJoin(organisations, eq(organisations.id, users.organisationId))
    .where(orgSlug ? and(eq(users.email, email), eq(organisations.slug, orgSlug)) : eq(users.email, email)),
);
if (matches.length !== 1) {
  console.error(matches.length ? `That address is in ${matches.length} tenants; add --org.` : "No account with that address.");
  process.exit(1);
}
const person = matches[0];
if (!person.studio) console.log(`Note: ${email} does not have the programme studio; grant it with scripts/studio-access.mts to see the project.`);

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}

const documentNames = (await readdir(documentsDir)).filter((f) => /\.(pdf|docx)$/i.test(f));
const documents = await Promise.all(documentNames.map(async (f) => ({ filename: f, bytes: new Uint8Array(await readFile(join(documentsDir, f))) })));
const source = await readProgrammeSources(documents);
const storeDir = join(builtDir, "_studio");
const settings = JSON.parse(await readFile(join(storeDir, "settings.json"), "utf8"));
const answerFiles = (await readdir(storeDir)).filter((f) => f.endsWith(".json") && !/^(source|settings|notes-.*)\.json$|\.unreadable\.json$/.test(f));
const built = (await walk(builtDir)).filter((p) => !relative(builtDir, p).startsWith(`_studio${sep}`) && /\.(docx|xlsx)$/i.test(p));
if (!answerFiles.includes("study-units.json")) {
  console.error("The built folder has no study units (_studio/study-units.json).");
  process.exit(1);
}

/*
 * --replace <project id>: the same project, rebuilt. Its answers and
 * documents are swapped for the new ones, so it is not loaded twice. Refused
 * once its study units are approved: a sign-off is of what was shown, and
 * changing it underneath would leave the approval standing on something
 * nobody approved.
 */
const replaceId = value("replace");
const oldKeys: string[] = [];

const id = await withTenant(person.organisationId, async (tx) => {
  let project: { id: string };
  if (replaceId) {
    const [existing] = await tx.select({ id: studioProjects.id, approvedAt: studioProjects.approvedAt }).from(studioProjects).where(eq(studioProjects.id, replaceId));
    if (!existing) throw new Error(`No studio project ${replaceId} in ${person.orgSlug}.`);
    if (existing.approvedAt) throw new Error("That project's study units are already approved; load the rebuild as a new project instead.");
    const old = await tx.select({ key: studioFiles.storageKey }).from(studioFiles).where(eq(studioFiles.projectId, existing.id));
    oldKeys.push(...old.map((o) => o.key));
    await tx.delete(studioFiles).where(eq(studioFiles.projectId, existing.id));
    await tx.delete(studioAnswers).where(eq(studioAnswers.projectId, existing.id));
    await tx.update(studioProjects).set({ title: source.title, saqaId: source.saqaId || null, status: "built", source, settings, message: null, updatedAt: new Date() }).where(eq(studioProjects.id, existing.id));
    project = { id: existing.id };
  } else {
    [project] = await tx
      .insert(studioProjects)
      .values({
        organisationId: person.organisationId,
        title: source.title,
        saqaId: source.saqaId || null,
        status: "built",
        source,
        settings,
        createdById: person.id,
        message: null,
      })
      .returning({ id: studioProjects.id });
  }
  for (const file of answerFiles) {
    const value = JSON.parse(await readFile(join(storeDir, file), "utf8"));
    await tx.insert(studioAnswers).values({ organisationId: person.organisationId, projectId: project.id, key: file.replace(/\.json$/, ""), value });
  }
  const store = async (kind: "source" | "built", path: string, bytes: Uint8Array) => {
    const key = buildStorageKey(person.organisationId, `studio-${project.id}`, path, "programme");
    const stored = await putObject(key, bytes);
    await tx.insert(studioFiles).values({ organisationId: person.organisationId, projectId: project.id, kind, path, storageKey: key, sizeBytes: stored.sizeBytes });
  };
  for (const d of documents) await store("source", d.filename, d.bytes);
  for (const p of built) await store("built", relative(builtDir, p).split(sep).join("/"), new Uint8Array(await readFile(p)));
  await recordAudit(tx, { organisationId: person.organisationId, actorId: null, action: replaceId ? "studio.project_reloaded_from_server" : "studio.project_loaded_from_server", entityType: "studio_project", entityId: project.id });
  return project.id;
});

// Only once the new documents are recorded: a failure above keeps the old ones.
for (const key of oldKeys) await deleteObject(key).catch(() => console.log(`Note: could not remove ${key} from storage.`));

console.log(`Loaded ${source.saqaId} ${source.title} for ${email} (${person.orgSlug}): ${answerFiles.length} answers, ${built.length} documents. /studio/${id}`);
process.exit(0);
