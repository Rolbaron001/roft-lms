/**
 * Serif fonts out of the Word files a provider has already filed, the same way
 * an upload now does (lib/document-fonts.ts). Written on 18 December 2026,
 * when Heidi found serif text in the three programmes already on live.
 *
 *   npx tsx scripts/document-fonts.mts            say what it would change
 *   npx tsx scripts/document-fonts.mts --apply    change it
 *
 * Calibri as well (Roland, 18 December 2026: Curiosa's documents move to Open
 * Sans, except those Heidi created, which keep her Calibri):
 *   npx tsx scripts/document-fonts.mts --provider curiosa --also "Calibri,Calibri Light" --keep-creator Heidi
 * --keep-creator leaves any file whose recorded creator contains that name; a
 * file with no creator recorded is converted, since nobody can say it is hers.
 *
 * Only providers with their own typeface, and only programme files and folder
 * uploads still waiting for a decision. Each converted file is written under a
 * new key and the record moved to it; the original stays where it was, so a
 * conversion can be undone by pointing the record back. Learners' evidence is
 * never touched. Slide decks are listed but left: they are shown through a PDF
 * made from them, which would have to be made again.
 */
import { config } from "dotenv";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

config({ path: ".env.local" });

const { withPlatformScope, withTenant } = await import("../db/client");
const { organisations, programmeDocuments, aiImportJobs } = await import("../db/schema");
const { buildStorageKey, getObject, putObject } = await import("../lib/storage");
const { houseFaces, toHouseFonts } = await import("../lib/document-fonts");

const apply = process.argv.includes("--apply");
const flag = (name: string) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const onlyProvider = flag("--provider");
const alsoReplace = (flag("--also") ?? "").split(",").map((face) => face.trim()).filter(Boolean);
const keepName = flag("--keep-creator");
const options = {
  alsoReplace,
  keepCreator: keepName ? new RegExp(keepName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined,
};
if ((alsoReplace.length || keepName) && !onlyProvider) {
  console.log("--also and --keep-creator are one provider's decision: name it with --provider.");
  process.exit(1);
}
console.log(apply ? "Changing documents." : "Dry run: nothing is changed. Add --apply to change it.");
if (alsoReplace.length) console.log(`Also replacing: ${alsoReplace.join(", ")}.`);
if (keepName) console.log(`Leaving files created by: ${keepName}.`);

const providers = (
  await withPlatformScope("finding providers with their own typeface", (tx) =>
    tx.select({ id: organisations.id, slug: organisations.slug, typeface: organisations.typeface }).from(organisations).where(isNotNull(organisations.typeface)),
  )
).filter((provider) => !onlyProvider || provider.slug === onlyProvider);

let total = 0;
for (const provider of providers) {
  const faces = houseFaces(provider.typeface);
  if (!faces) continue;
  console.log(`\n${provider.slug}: serif fonts become ${faces.text} (text) and ${faces.heading} (headings).`);

  const documents = await withTenant(provider.id, (tx) =>
    tx
      .select({ id: programmeDocuments.id, filename: programmeDocuments.filename, storageKey: programmeDocuments.storageKey })
      .from(programmeDocuments)
      .where(eq(programmeDocuments.organisationId, provider.id)),
  );
  let changedHere = 0;
  for (const document of documents) {
    if (!/\.(docx|pptx)$/i.test(document.filename)) continue;
    const bytes = await getObject(document.storageKey).catch(() => null);
    if (!bytes) {
      console.log(`  missing file: ${document.filename}`);
      continue;
    }
    const result = await toHouseFonts(bytes, document.filename, faces, options);
    if (result.kept) {
      console.log(`  kept (created by ${result.creator}): ${document.filename}`);
      continue;
    }
    if (result.changed === 0) continue;
    if (/\.pptx$/i.test(document.filename)) {
      console.log(`  left (slide deck, ${result.changed} fonts): ${document.filename}`);
      continue;
    }
    changedHere++;
    console.log(`  ${result.changed} fonts: ${document.filename}`);
    if (!apply) continue;
    const stored = await putObject(
      buildStorageKey(provider.id, "fonts", document.filename, "programme"),
      result.bytes,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    await withTenant(provider.id, (tx) =>
      tx
        .update(programmeDocuments)
        .set({ storageKey: stored.storageKey, sha256: stored.sha256, sizeBytes: stored.sizeBytes })
        .where(and(eq(programmeDocuments.id, document.id), eq(programmeDocuments.storageKey, document.storageKey))),
    );
    console.log(`    was ${document.storageKey}`);
  }

  // Folder uploads still waiting for a person: their files are converted where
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
      const result = await toHouseFonts(bytes, path, faces, options);
      if (result.changed === 0) continue;
      changedHere++;
      console.log(`  ${result.changed} fonts (waiting upload ${job.id.slice(0, 8)}): ${path}`);
      if (apply) await putObject(key, result.bytes, "application/octet-stream");
    }
  }
  console.log(`  ${changedHere} ${changedHere === 1 ? "file" : "files"} ${apply ? "changed" : "to change"}.`);
  total += changedHere;
}
console.log(`\n${total} in all.`);
process.exit(0);
