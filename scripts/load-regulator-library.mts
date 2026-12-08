/**
 * Loads a folder of regulator documents into the shared regulator library
 * (job sheet D119).
 *
 *   npx tsx scripts/load-regulator-library.mts <folder>
 *
 * Each file is described from lib/regulator-catalogue.ts where it is known,
 * and titled from its name where not. Files already held (the same bytes) are
 * recognised and not added twice, so running it again adds only what is new.
 * Working files (.DS_Store, the superseded draft communiqué) are skipped.
 *
 * Writes through the owner connection, as the platform page does; the
 * application role cannot write this table at all.
 */
import { config } from "dotenv";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

config({ path: ".env.local" });

const { storeRegulatorDocument } = await import("../lib/regulator-library");

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: npx tsx scripts/load-regulator-library.mts <folder>");
  process.exit(1);
}

const root = resolve(folder);
const names = (await readdir(root)).sort((a, b) => a.localeCompare(b));
let added = 0;
let held = 0;
let skipped = 0;
const unknown: string[] = [];

for (const name of names) {
  const path = join(root, name);
  if (!(await stat(path)).isFile()) continue;
  const result = await storeRegulatorDocument({ filename: name, bytes: new Uint8Array(await readFile(path)) });
  if (result.outcome === "added") {
    added += 1;
    if (!result.fromCatalogue) unknown.push(name);
    console.log(`added    ${result.title}`);
  } else if (result.outcome === "already_held") {
    held += 1;
    console.log(`held     ${result.title}`);
  } else {
    skipped += 1;
    console.log(`skipped  ${name}`);
  }
}

console.log(`\n${added} added, ${held} already held, ${skipped} skipped.`);
if (unknown.length > 0) {
  console.log(`Not in the catalogue, titled from the file name: ${unknown.join(", ")}`);
}
process.exit(0);
