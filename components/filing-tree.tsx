import Link from "next/link";
import type { FilingFolder } from "@/lib/programme-filing";

/** Every document in a folder and the folders within it. */
function count(folder: FilingFolder): number {
  return folder.documents.length + folder.folders.reduce((sum, inner) => sum + count(inner), 0);
}

/**
 * A programme's filing system as a folder tree (D138), the same on the
 * programme's files and on the qualification's own page (D142, meeting of 18
 * December 2026: "Add a folder tree view to the qualifications documents
 * section in the LMS to mirror the organization structure in program
 * studio"). A link opens the document in the reader, beside the same tree.
 */
export function FilingTree({
  tree,
  base,
  open,
  current,
  marked,
  words,
  counts = false,
}: {
  tree: FilingFolder[];
  /** Where a document opens: `${base}/${id}`. */
  base: string;
  /** The keys of the folders opened to begin with. */
  open: Set<string>;
  current?: string;
  marked: Set<string>;
  words: { guide: string; marked: string };
  /** Shows how many documents each folder holds. */
  counts?: boolean;
}) {
  const folderView = (folder: FilingFolder, depth: number) => (
    <details key={folder.key} open={open.has(folder.key)} className={depth ? "ml-2" : "mb-1"}>
      <summary className={`flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1 hover:bg-[var(--border)]/40 ${depth ? "text-xs font-semibold text-[var(--muted)]" : "font-semibold"}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0 opacity-60">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
        <span className="truncate">{folder.title}</span>
        {counts ? <span className="text-xs font-normal tabular-nums text-[var(--muted)]">{count(folder)}</span> : null}
      </summary>
      <ul className="ml-3 border-l border-[var(--border)]">
        {folder.documents.map((d) => (
          <li key={d.id}>
            <Link
              href={`${base}/${d.id}`}
              title={d.name}
              aria-current={d.id === current ? "page" : undefined}
              className={`flex items-center gap-1.5 py-1 pl-3 pr-2 ${d.guide ? "pl-6 text-xs" : ""} ${
                d.id === current ? "-ml-px border-l-2 border-[var(--brand-primary)] font-semibold text-[var(--brand-primary)]" : "text-[var(--muted)] hover:text-[var(--brand-primary)]"
              }`}
            >
              <span className="truncate">{d.guide ? words.guide : d.label}</span>
              {marked.has(d.id) ? <span title={words.marked} className="ml-auto h-2 w-2 shrink-0 rounded-full bg-amber-400" /> : null}
            </Link>
          </li>
        ))}
        {folder.folders.map((f) => (
          <li key={f.key}>{folderView(f, depth + 1)}</li>
        ))}
      </ul>
    </details>
  );
  return <>{tree.map((folder) => folderView(folder, 0))}</>;
}
