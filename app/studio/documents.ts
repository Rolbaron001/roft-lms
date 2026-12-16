/**
 * The built documents of a studio project, in the order they are read
 * (Roland, 16 December 2026: "I want to browse them directly from the screen.
 * Look at a document and move to another."). The programme documents first,
 * then each study unit: its workbooks in order, each followed by its assessor
 * guide, then its summative versions with theirs.
 */

export type StudioDocument = { id: string; path: string; label: string; guide: boolean; readable: boolean };
export type StudioDocumentGroup = { title: string; documents: StudioDocument[] };

const PROGRAMME_ORDER = [/Study Unit Alignment/i, /Learning Programme Matrix/i, /Rollout Schedule\.docx$/i, /Rollout Schedule\.xlsx$/i, /Handbook/i, /Development Notes/i];

function describe(path: string): { label: string; guide: boolean; rank: number } {
  const name = path.split("/").pop() ?? path;
  const guide = /\bAG\.docx$/i.test(name);
  const wb = name.match(/\bWB(\d+)\b/i);
  if (wb) return { label: guide ? `Workbook ${wb[1]}: assessor guide` : `Workbook ${wb[1]}`, guide, rank: Number(wb[1]) * 10 + (guide ? 1 : 0) };
  const sa = name.match(/\bSA(\d+)\s+V(\d+)\b/i);
  if (sa) return { label: `Summative ${sa[1]}, Version ${sa[2]}${guide ? ": assessor guide" : ""}`, guide, rank: 100000 + Number(sa[2]) * 10 + (guide ? 1 : 0) };
  const ho = name.match(/\bHO(\d+)\b/i);
  if (ho) return { label: `Handout ${ho[1]}`, guide: false, rank: 200000 + Number(ho[1]) };
  const fp = name.match(/\bFP(\d+)\b/i);
  if (fp) return { label: `Facilitation plan, lecture ${fp[1]}`, guide: false, rank: 300000 + Number(fp[1]) };
  if (/\bMock EISA\b/i.test(name)) return { label: guide ? "Mock EISA: assessor guide" : "Mock EISA", guide, rank: 10 + (guide ? 1 : 0) };
  const programme = PROGRAMME_ORDER.findIndex((r) => r.test(name));
  const plain = name.replace(/^[A-Z]{1,4}\s+\d{4,6}\s+/, "").replace(/\.docx$/i, "").replace(/\.xlsx$/i, " (Excel)");
  return { label: plain, guide: false, rank: programme === -1 ? 50 : programme };
}

export function studioDocuments(files: { id: string; path: string; kind: string }[]): StudioDocumentGroup[] {
  const groups = new Map<string, (StudioDocument & { rank: number })[]>();
  for (const f of files) {
    if (f.kind !== "built") continue;
    const folder = f.path.includes("/") ? f.path.split("/")[0] : "Programme documents";
    const d = describe(f.path);
    const list = groups.get(folder) ?? [];
    list.push({ id: f.id, path: f.path, label: d.label, guide: d.guide, readable: /\.docx$/i.test(f.path), rank: d.rank });
    groups.set(folder, list);
  }
  const unitNumber = (title: string) => Number(title.match(/(\d+)/)?.[1] ?? 0);
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "Programme documents" ? -1 : b === "Programme documents" ? 1 : unitNumber(a) - unitNumber(b)))
    .map(([title, documents]) => ({
      title,
      documents: documents.sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path)).map((d) => ({ id: d.id, path: d.path, label: d.label, guide: d.guide, readable: d.readable })),
    }));
}
