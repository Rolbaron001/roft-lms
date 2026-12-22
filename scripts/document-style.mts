/**
 * The Learning Material style on the Word files a provider has already filed,
 * the same way an upload now does (lib/document-style.ts). Written on 22
 * December 2026, when Roland and Heidi settled the style from Heidi's example
 * workbook and asked for every document on the LMS to follow it.
 *
 *   npx tsx scripts/document-style.mts            say what it would change
 *   npx tsx scripts/document-style.mts --apply    change it
 *   npx tsx scripts/document-style.mts --provider curiosa --apply
 *
 * Only providers with a house look of their own (the Foundation look), and only
 * their programme documents. Each restyled file is written under a new key and
 * the record moved to it; the original stays where it was, so a restyle can be
 * undone by pointing the record back. The words of the documents are not
 * touched. Learners' evidence is never touched. Run it as the app's own user
 * (`docker exec -u nextjs`), or the files it writes cannot be replaced later.
 */
import { config } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope, withTenant } = await import("../db/client");
const { aiImportJobs, organisations, programmeDocuments, qualifications, studyUnits, curriculumModules } = await import("../db/schema");
const { buildStorageKey, getObject, putObject } = await import("../lib/storage");
const { documentLine, toLearningMaterial } = await import("../lib/document-style");
const { documentLook, restylesUploads } = await import("../lib/document-look");

const apply = process.argv.includes("--apply");
const at = process.argv.indexOf("--provider");
const onlyProvider = at > 0 ? process.argv[at + 1] : undefined;
console.log(apply ? "Changing documents." : "Dry run: nothing is changed. Add --apply to change it.");

const providers = (
  await withPlatformScope("finding providers for the Learning Material style", (tx) => tx.select({ id: organisations.id, slug: organisations.slug }).from(organisations))
).filter((provider) => !onlyProvider || provider.slug === onlyProvider);

const year = new Date().getFullYear();
let total = 0;
for (const provider of providers) {
  const look = await documentLook(provider.id);
  if (!restylesUploads(look)) continue;
  const footer = `© ${year} ${look.ownerName}`;
  console.log(`\n${provider.slug}: the Learning Material style, footer "${footer}".`);

  const [quals, units, modules, documents] = await withTenant(provider.id, async (tx) => [
    await tx.select({ id: qualifications.id, title: qualifications.title, saqaId: qualifications.saqaId }).from(qualifications).where(eq(qualifications.organisationId, provider.id)),
    await tx.select({ id: studyUnits.id, qualificationId: studyUnits.qualificationId }).from(studyUnits).where(eq(studyUnits.organisationId, provider.id)),
    await tx.select({ id: curriculumModules.id, qualificationId: curriculumModules.qualificationId }).from(curriculumModules).where(eq(curriculumModules.organisationId, provider.id)),
    await tx
      .select({
        id: programmeDocuments.id,
        title: programmeDocuments.title,
        filename: programmeDocuments.filename,
        storageKey: programmeDocuments.storageKey,
        qualificationId: programmeDocuments.qualificationId,
        studyUnitId: programmeDocuments.studyUnitId,
        curriculumModuleId: programmeDocuments.curriculumModuleId,
      })
      .from(programmeDocuments)
      .where(eq(programmeDocuments.organisationId, provider.id)),
  ]);
  const qualificationOf = (d: (typeof documents)[number]) =>
    quals.find((q) => q.id === (d.qualificationId ?? units.find((u) => u.id === d.studyUnitId)?.qualificationId ?? modules.find((m) => m.id === d.curriculumModuleId)?.qualificationId));

  let changedHere = 0;
  for (const document of documents) {
    if (!/\.docx$/i.test(document.filename)) continue;
    const bytes = await getObject(document.storageKey).catch(() => null);
    if (!bytes) {
      console.log(`  missing file: ${document.filename}`);
      continue;
    }
    // The header's line as in Heidi's example: "SAQA ID 118706 | Occupational Certificate: Marketing Coordinator: Workbook 2".
    const q = qualificationOf(document);
    const id = q?.saqaId ? (/^SP/i.test(q.saqaId) ? q.saqaId : `SAQA ID ${q.saqaId}`) : "";
    const line = [id, q ? `${q.title}: ${document.title}` : document.title].filter(Boolean).join(" | ");
    const result = await toLearningMaterial(bytes, document.filename, look, line, footer);
    if (!result.changed) {
      console.log(`  left (${result.reason}): ${document.filename}`);
      continue;
    }
    changedHere++;
    console.log(`  restyled: ${document.filename}`);
    if (!apply) continue;
    const stored = await putObject(buildStorageKey(provider.id, "style", document.filename, "programme"), result.bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    await withTenant(provider.id, (tx) =>
      tx
        .update(programmeDocuments)
        .set({ storageKey: stored.storageKey, sha256: stored.sha256, sizeBytes: stored.sizeBytes })
        .where(and(eq(programmeDocuments.id, document.id), eq(programmeDocuments.storageKey, document.storageKey))),
    );
    console.log(`    was ${document.storageKey}`);
  }
  // Folder uploads still waiting for a person: their files are restyled where
  // they are staged, since nothing has been filed or fingerprinted from them yet.
  const waiting = await withTenant(provider.id, (tx) =>
    tx
      .select({ id: aiImportJobs.id, stagedFiles: aiImportJobs.stagedFiles })
      .from(aiImportJobs)
      .where(and(eq(aiImportJobs.organisationId, provider.id), inArray(aiImportJobs.status, ["proposed"]))),
  );
  for (const job of waiting) {
    for (const [path, key] of Object.entries(job.stagedFiles)) {
      if (!/\.docx$/i.test(path)) continue;
      const bytes = await getObject(key).catch(() => null);
      if (!bytes) continue;
      const result = await toLearningMaterial(bytes, path, look, documentLine(path), footer);
      if (!result.changed) continue;
      changedHere++;
      console.log(`  restyled (waiting upload ${job.id.slice(0, 8)}): ${path}`);
      if (apply) await putObject(key, result.bytes, "application/octet-stream");
    }
  }
  console.log(`  ${changedHere} ${changedHere === 1 ? "file" : "files"} ${apply ? "restyled" : "to restyle"}.`);
  total += changedHere;
}
console.log(`\n${total} in all.`);
process.exit(0);
