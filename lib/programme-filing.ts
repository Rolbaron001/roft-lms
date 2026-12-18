/**
 * A programme's filing system (Roland, 17 December 2026: "a proper filing
 * system ... the folder view should appear in the left panel when browsing a
 * programme so that one keeps track of where you are").
 *
 * One set of rules files a programme's documents, in the studio while it is
 * built and on the programme once it is in the LMS, so a document is in the
 * same place in both. The folders come from what a document is (its name and,
 * where known, its kind), never from where somebody happened to put it:
 *
 *   Programme documents
 *   Study Unit 1
 *     Workbooks (each with its assessor guide)
 *     Summative assessments (each version with its guide)
 *     Handouts
 *     Facilitation plans
 *     Other documents
 *   ...
 *   Regulator documents
 *
 * Imports nothing, so a client component can use it.
 */

export type FilingEntry = {
  id: string;
  /** The file's path or name; only the last part and a "Study Unit N" in it are read. */
  path: string;
  /**
   * "source" for a regulator document; otherwise the LMS's document kind
   * (workbook, summative_memorandum ...), which files a document whose name
   * does not follow the naming convention.
   */
  kind?: string;
  /** The study unit the LMS files it under ("Study Unit 2", or the unit's own code), ahead of any read from the name. */
  unit?: string | null;
};

/** The LMS's document kinds, for a name that does not say what the document is. */
const BY_KIND: Record<string, { sub: (typeof SUB)[number]; guide: boolean }> = {
  workbook: { sub: "Workbooks", guide: false },
  workbook_memorandum: { sub: "Workbooks", guide: true },
  summative_assessment: { sub: "Summative assessments", guide: false },
  summative_memorandum: { sub: "Summative assessments", guide: true },
  facilitation_plan: { sub: "Facilitation plans", guide: false },
};

export type FiledDocument = {
  id: string;
  path: string;
  name: string;
  label: string;
  /** An assessor guide, shown under the paper it belongs to. */
  guide: boolean;
  /** Read on screen: Word or PDF. */
  readable: boolean;
};

export type FilingFolder = {
  /** Stable, for links and for the folder written to disk: "Study Unit 1/Workbooks". */
  key: string;
  title: string;
  documents: FiledDocument[];
  folders: FilingFolder[];
};

const PROGRAMME = "Programme documents";
const REGULATOR = "Regulator documents";
const MODERATION = "Moderation";
const SUB = ["Workbooks", "Summative assessments", "Handouts", "Facilitation plans", "Other documents"] as const;
const PROGRAMME_ORDER = [/Study Unit Alignment/i, /Learning Programme Matrix/i, /Rollout Schedule\.docx$/i, /Rollout Schedule\.xlsx$/i, /Handbook/i, /Mock EISA/i, /\bFISA\b/i, /Development Notes/i];

type Placed = { top: string; sub: (typeof SUB)[number] | null; label: string; guide: boolean; rank: number };

/** Where one document belongs, and what it is called on screen. */
export function place(entry: FilingEntry): Placed {
  const name = entry.path.split("/").pop() ?? entry.path;
  if (entry.kind === "source") return { top: REGULATOR, sub: null, label: name.replace(/\.(docx|pdf|xlsx)$/i, ""), guide: false, rank: 0 };
  // The moderator's reports on the programme, together (17 December 2026).
  if (entry.kind === "moderation_report") return { top: MODERATION, sub: null, label: name.replace(/\.(docx|pdf|xlsx)$/i, ""), guide: false, rank: 0 };
  const unitMatch = (entry.unit ?? "").match(/(\d+)\s*$/) ?? entry.path.match(/Study Unit\s*(\d+)/i) ?? name.match(/\bSU\s?(\d+)\b/i);
  const top = unitMatch ? `Study Unit ${Number(unitMatch[1])}` : entry.unit ? entry.unit : PROGRAMME;
  const guide = /\bAG\.docx$/i.test(name) || /assessor guide|memorandum/i.test(name);
  const wb = name.match(/\bWB\s?(\d+)\b/i);
  if (wb) return { top, sub: "Workbooks", label: guide ? `Workbook ${Number(wb[1])}: assessor guide` : `Workbook ${Number(wb[1])}`, guide, rank: Number(wb[1]) * 10 + (guide ? 1 : 0) };
  const sa = name.match(/\bSA\s?(\d+)\s+V(\d+)\b/i);
  if (sa) return { top, sub: "Summative assessments", label: `Summative ${Number(sa[1])}, Version ${Number(sa[2])}${guide ? ": assessor guide" : ""}`, guide, rank: Number(sa[2]) * 10 + (guide ? 1 : 0) };
  const ho = name.match(/\bHO\s?(\d+)\b/i);
  if (ho) return { top, sub: "Handouts", label: `Handout ${Number(ho[1])}`, guide: false, rank: Number(ho[1]) };
  const fp = name.match(/\bFP\s?(\d+)\b/i);
  if (fp) return { top, sub: "Facilitation plans", label: `Facilitation plan, lecture ${Number(fp[1])}`, guide: false, rank: Number(fp[1]) };
  // A skills programme's FISA (D144): "CF SP-220320 FISA V1 Part 1 AG", with the programme documents.
  const fisa = name.match(/\bFISA\s+V(\d+)\s+Part\s+(\d)\b/i);
  if (fisa && top === PROGRAMME) {
    const rank = PROGRAMME_ORDER.findIndex((r) => r.test(name));
    return { top, sub: null, label: `FISA Version ${Number(fisa[1])}, Part ${fisa[2]} (${fisa[2] === "1" ? "written" : "practical"})${guide ? ": assessor guide" : ""}`, guide, rank: rank * 2 + (guide ? 1 : 0) };
  }
  const plain = name.replace(/^[A-Z]{1,4}\s+(?:SP-?)?\d{4,6}\s+/, "").replace(/\.docx$/i, "").replace(/\.pdf$/i, " (PDF)").replace(/\.xlsx$/i, " (Excel)").replace(/\.pptx$/i, " (slides)").replace(/_/g, " ");
  const byKind = entry.kind ? BY_KIND[entry.kind] : undefined;
  if (byKind && top !== PROGRAMME) return { top, sub: byKind.sub, label: plain, guide: byKind.guide, rank: 0 };
  if (top === PROGRAMME) {
    const rank = PROGRAMME_ORDER.findIndex((r) => r.test(name));
    return { top, sub: null, label: plain, guide, rank: rank === -1 ? 50 : rank * 2 + (guide ? 1 : 0) };
  }
  return { top, sub: "Other documents", label: plain, guide, rank: 0 };
}

const topRank = (title: string) =>
  title === PROGRAMME ? -1 : title === REGULATOR ? 1e6 : title === MODERATION ? 1e6 + 1 : Number(title.match(/(\d+)/)?.[1] ?? 1e5);

/** The programme's folders, in reading order, each document once. */
export function fileTree(entries: FilingEntry[]): FilingFolder[] {
  const tops = new Map<string, Map<string, (FiledDocument & { rank: number })[]>>();
  for (const entry of entries) {
    const p = place(entry);
    const name = entry.path.split("/").pop() ?? entry.path;
    const subs = tops.get(p.top) ?? new Map();
    const list = subs.get(p.sub ?? "") ?? [];
    list.push({ id: entry.id, path: entry.path, name, label: p.label, guide: p.guide, readable: /\.(docx|pdf)$/i.test(name), rank: p.rank });
    subs.set(p.sub ?? "", list);
    tops.set(p.top, subs);
  }
  const sorted = (list: (FiledDocument & { rank: number })[]) =>
    list.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).map((d) => ({ id: d.id, path: d.path, name: d.name, label: d.label, guide: d.guide, readable: d.readable }));
  return [...tops.entries()]
    .sort(([a], [b]) => topRank(a) - topRank(b))
    .map(([title, subs]) => ({
      key: title,
      title,
      documents: sorted(subs.get("") ?? []),
      folders: SUB.filter((s) => subs.has(s)).map((s) => ({ key: `${title}/${s}`, title: s, documents: sorted(subs.get(s)!), folders: [] })),
    }));
}

/** Every document in reading order, for Previous and Next. */
export function inOrder(tree: FilingFolder[]): (FiledDocument & { folder: string })[] {
  const out: (FiledDocument & { folder: string })[] = [];
  const walk = (folder: FilingFolder) => {
    for (const d of folder.documents) out.push({ ...d, folder: folder.key });
    folder.folders.forEach(walk);
  };
  tree.forEach(walk);
  return out;
}

/** The folder a document is filed in, as a path for the holding folder on disk. */
export function folderOf(tree: FilingFolder[], id: string): string | null {
  return inOrder(tree).find((d) => d.id === id)?.folder ?? null;
}
