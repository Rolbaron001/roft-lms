/**
 * Reads the words inside every library document filed before the library
 * could be searched (8 December 2026), so search finds them by what they say.
 *
 *   npx tsx scripts/index-library-text.mts          only documents never read
 *   npx tsx scripts/index-library-text.mts --all    every document again, after
 *                                                   the reading itself improves
 *
 * Covers the provider libraries (every tenant's library_documents) and the
 * shared regulator library. Only rows never read (search_text null) are
 * touched, so running it again does nothing new; a file with no words to read
 * (a scan, a workbook) is stored as empty and not tried again. Nothing about
 * a document changes but its search text.
 *
 * Runs through the owner connection because it crosses tenants, which is the
 * kind of access withPlatformScope exists for and audits by its reason.
 */
import { config } from "dotenv";

config({ path: ".env.local" });

const { isNull, eq } = await import("drizzle-orm");
const { withPlatformScope } = await import("../db/client");
const { libraryDocuments, regulatorDocuments } = await import("../db/schema");
const { getObject } = await import("../lib/storage");
const { searchableText } = await import("../lib/document-text");

const everything = process.argv.includes("--all");
let read = 0;
let empty = 0;
let missing = 0;

for (const table of [libraryDocuments, regulatorDocuments] as const) {
  const rows = await withPlatformScope("listing library documents not yet indexed for search", (tx) =>
    tx
      .select({ id: table.id, filename: table.filename, storageKey: table.storageKey })
      .from(table)
      .where(everything ? undefined : isNull(table.searchText)),
  );
  for (const row of rows) {
    let text = "";
    try {
      text = await searchableText(row.filename, await getObject(row.storageKey));
    } catch {
      missing += 1;
      console.log(`missing  ${row.filename}`);
      continue;
    }
    await withPlatformScope("storing a library document's search text", (tx) =>
      tx.update(table).set({ searchText: text }).where(eq(table.id, row.id)),
    );
    if (text) read += 1;
    else empty += 1;
    console.log(`${text ? "read " : "empty"}    ${row.filename}`);
  }
}

console.log(`\n${read} read, ${empty} with no text to read, ${missing} files not found.`);
process.exit(0);
