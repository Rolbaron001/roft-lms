/**
 * Builds a whole programme from its three regulator documents, on this
 * machine, through Claude Code signed in here (no token is passed, so the
 * local sign-in is used). The same engine runs on the server through a
 * person's own AI extension; this is how the engine is tested against a real
 * qualification (118706, job sheet D134).
 *
 *   npx tsx scripts/studio-build.mts <folder with the three PDFs> <output folder> [--units-only] [--only=wb-3,sa-2-v1] [--concurrency=2] [--model=opus]
 *
 * Every model answer is kept in <output>/_studio/, so a run that stops is
 * resumed by running it again, and --only=KEY rewrites just that document.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const { readProgrammeSources } = await import("../lib/studio/sources");
const { buildProgramme } = await import("../lib/studio/build");
const { askWith } = await import("../lib/studio/ask");
const { claudeCodeProvider } = await import("../lib/extensions/claude-code");
const { holidayDates } = await import("../lib/public-holidays");

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}`))?.split("=")[1];
const [sourceDir, outDir] = args.filter((a) => !a.startsWith("--"));
if (!sourceDir || !outDir) {
  console.error("Usage: studio-build.mts <source folder> <output folder> [--units-only] [--only=keys] [--concurrency=n] [--model=name]");
  process.exit(1);
}

const pdfs = (await readdir(sourceDir)).filter((f) => /\.(pdf|docx)$/i.test(f));
const files = await Promise.all(pdfs.map(async (f) => ({ filename: f, bytes: new Uint8Array(await readFile(join(sourceDir, f))) })));
const source = await readProgrammeSources(files);
console.log(`${source.saqaId} ${source.title}: ${source.modules.length} modules, ${source.exitLevelOutcomes.length} exit level outcomes`);
for (const n of source.notes) console.log(`  note: ${n}`);

const storeDir = join(outDir, "_studio");
await mkdir(storeDir, { recursive: true });
await writeFile(join(storeDir, "source.json"), JSON.stringify({ ...source, text: undefined }, null, 1));
const store = {
  async read(key: string) {
    try {
      return JSON.parse(await readFile(join(storeDir, `${key}.json`), "utf8"));
    } catch {
      return null;
    }
  },
  async write(key: string, value: unknown) {
    await writeFile(join(storeDir, `${key}.json`), JSON.stringify(value, null, 1));
  },
};

// The provider's look: Curiosa Foundation (colours from branding/curiosa-foundation/provider.sql).
const logoPath = flag("logo");
const logoPng = logoPath ? new Uint8Array(await readFile(logoPath)) : null;
const aspect = logoPng ? new DataView(logoPng.buffer, logoPng.byteOffset).getUint32(16) / new DataView(logoPng.buffer, logoPng.byteOffset).getUint32(20) : 1;
const look = {
  providerName: flag("provider-name")?.replace(/_/g, " ") ?? "Curiosa Foundation",
  primary: "#0A2B65",
  accent: "#CB876E",
  soft: "#FBF3F2",
  headingFont: "Montserrat",
  bodyFont: "Open Sans",
  secondary: "#74423F",
  text: "#1C1C1C",
  logoPng,
  logoAspect: aspect,
};

const only = flag("only")?.split(",");
const started = Date.now();
const out = await buildProgramme({
  source,
  ask: askWith(claudeCodeProvider, { model: flag("model") ?? "opus" }),
  store,
  look,
  naming: { provider: flag("prefix") ?? "CF", programme: source.saqaId },
  rules: {
    induction: "2027-01-13",
    inductionStart: "18:30",
    inductionEnd: "19:30",
    firstLecture: "2027-01-20",
    weekday: 3,
    perMonth: 3,
    lectureStart: "18:30",
    lectureEnd: "20:30",
    summativeEnd: "21:30",
    moderationDays: 21,
    eisaPreparation: 3,
    holidays: holidayDates("ZA", 2027, 2029),
  },
  cohortName: `${source.title.replace(/^Occupational Certificate:\s*/i, "")} Cohort 13012027`,
  year: 2027,
  concurrency: Number(flag("concurrency") ?? 2),
  only: only ? (key) => only.includes(key) : undefined,
  // --notes=file.json: {"study-units": "..."}, the designer's instruction for
  // a document written again, as "Propose again" and "Write it again" give it.
  guidance: flag("notes") ? (JSON.parse(await readFile(flag("notes")!, "utf8")) as Record<string, string>) : undefined,
  studyUnitsOnly: args.includes("--units-only"),
  log: (line) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`),
});

for (const u of out.plan.studyUnits) console.log(`SU${u.number} (ELO ${u.outcomes.join(",")}): ${u.title} | ${u.primary.join(", ")}`);
console.log(`${out.docs.workbooks.length} workbooks: ${out.docs.workbooks.map((w) => `WB${w.number} ${w.module}${w.parts > 1 ? ` pt${w.part}` : ""}`).join("; ")}`);
for (const [name, bytes] of out.files) {
  const path = join(outDir, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
}
// The settings as the studio stores them, for scripts/studio-import.mts.
await writeFile(
  join(storeDir, "settings.json"),
  JSON.stringify(
    {
      prefix: flag("prefix") ?? "CF",
      cohortName: `${source.title.replace(/^Occupational Certificate:\s*/i, "")} Cohort 13012027`,
      year: 2027,
      induction: "2027-01-13",
      inductionStart: "18:30",
      inductionEnd: "19:30",
      firstLecture: "2027-01-20",
      weekday: 3,
      perMonth: 3,
      lectureStart: "18:30",
      lectureEnd: "20:30",
      summativeEnd: "21:30",
      moderationDays: 21,
      eisaPreparation: 3,
    },
    null,
    1,
  ),
);
console.log(`Wrote ${out.files.size} files in ${Math.round((Date.now() - started) / 60000)} minutes.`);
for (const n of out.notes) if (n.lines.length) console.log(`${n.title}: ${n.lines.length}`);
