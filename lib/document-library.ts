import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { withTenant } from "@/db/client";
import { libraryDocuments, regulatorDocuments } from "@/db/schema";
import { isLearnerVisible } from "./records";
import type { AuthenticatedSession } from "./session";

/**
 * The library: one place for every document, on shelves (Roland, 8 December
 * 2026: "Regulator documents would merely be a shelf within the larger
 * library", and "a Learner shelf that would contain documents that learners
 * can access").
 *
 * Two collections behind it, kept as they are because their rules differ:
 *
 *   the provider's own documents (library_documents), one tenant's, filed by
 *   its administrators, and read under the rules in lib/records.ts: staff
 *   with `records:read` read all of them, everybody else only what is meant
 *   for learners;
 *
 *   the regulator's documents (regulator_documents), one copy for every
 *   provider, read with `regulator:read` and never by learners.
 *
 * A shelf is where a document sits; the shelf follows from what it is, so
 * nobody files a document twice. Searching looks at the words inside each
 * document as well as its title (lib/document-text.ts).
 */

export const SHELVES = [
  "learners",
  "regulator",
  "policy",
  "accreditation",
  "contract",
  "statutory",
  "operational",
  "other",
] as const;

export type Shelf = (typeof SHELVES)[number];

/** The shelf a provider's document sits on, from its category. */
export function shelfFor(category: string): Shelf {
  if (category === "learner_guide") return "learners";
  return (SHELVES as readonly string[]).includes(category) ? (category as Shelf) : "other";
}

export type LibraryEntry = {
  source: "provider" | "regulator";
  id: string;
  shelf: Shelf;
  /** A regulator document's kind: policy, guideline, circular… */
  kind: string | null;
  title: string;
  /** Issuer, reference, version and date, as one line. */
  facts: string[];
  /** A regulator document's "what it governs", or a provider document's description. */
  note: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  /** Learners can read it (provider documents only). */
  forLearners: boolean;
  /** The passage that matched a search, with [[ ]] around the matched words. */
  snippet: string | null;
  rank: number;
};

export type LibraryView = {
  entries: LibraryEntry[];
  /** Shelves this reader can see, whether or not anything is on them. */
  shelves: Shelf[];
  query: string | null;
};

/** Markers ts_headline puts around a match; turned into <mark> on the page. */
const START = "[[";
const STOP = "]]";

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * What this reader may see, searched when there is a query.
 *
 * The visibility rule is applied after the query and before anything is
 * returned, exactly as `library()` applies it, so a learner's search can never
 * surface a document they could not otherwise open: not its title, and not a
 * passage from inside it.
 */
export async function libraryView(
  session: AuthenticatedSession,
  options: { query?: string | null; includeSuperseded?: boolean } = {},
): Promise<LibraryView> {
  const query = options.query?.trim().slice(0, 200) || null;
  const readsAll = session.permissions.includes("records:read");
  const readsRegulator = session.permissions.includes("regulator:read");
  const shelves: Shelf[] = readsAll
    ? SHELVES.filter((shelf) => shelf !== "regulator" || readsRegulator)
    : readsRegulator
      ? ["learners", "regulator"]
      : ["learners"];

  const tsQuery = query ? sql`websearch_to_tsquery('english', ${query})` : null;
  const like = query ? `%${escapeLike(query)}%` : null;
  const headline = (text: SQL) =>
    sql<string | null>`ts_headline('english', coalesce(${text}, ''), ${tsQuery}, ${`MaxWords=30, MinWords=12, MaxFragments=1, StartSel=${START}, StopSel=${STOP}`})`;

  const providerStatuses = options.includeSuperseded ? ["current", "archived", "superseded"] : ["current", "archived"];

  const provider = await withTenant(session.organisationId, async (tx) => {
    const words = sql`to_tsvector('english', coalesce(${libraryDocuments.title}, '') || ' ' || coalesce(${libraryDocuments.description}, '') || ' ' || coalesce(${libraryDocuments.reference}, '') || ' ' || coalesce(${libraryDocuments.searchText}, ''))`;
    return tx
      .select({
        id: libraryDocuments.id,
        category: libraryDocuments.category,
        title: libraryDocuments.title,
        description: libraryDocuments.description,
        reference: libraryDocuments.reference,
        version: libraryDocuments.version,
        effectiveFrom: libraryDocuments.effectiveFrom,
        filename: libraryDocuments.filename,
        mimeType: libraryDocuments.mimeType,
        sizeBytes: libraryDocuments.sizeBytes,
        status: libraryDocuments.status,
        visibleToAll: libraryDocuments.visibleToAll,
        snippet: tsQuery ? headline(sql`${libraryDocuments.searchText}`) : sql<string | null>`null`,
        rank: tsQuery ? sql<number>`ts_rank(${words}, ${tsQuery})` : sql<number>`0`,
      })
      .from(libraryDocuments)
      .where(
        and(
          inArray(libraryDocuments.status, providerStatuses as ("current" | "archived" | "superseded")[]),
          tsQuery && like
            ? or(sql`${words} @@ ${tsQuery}`, ilike(libraryDocuments.title, like), ilike(libraryDocuments.filename, like))
            : undefined,
        ),
      )
      .orderBy(libraryDocuments.title);
  });

  const regulator = readsRegulator
    ? await withTenant(session.organisationId, async (tx) => {
        const words = sql`to_tsvector('english', coalesce(${regulatorDocuments.title}, '') || ' ' || coalesce(${regulatorDocuments.reference}, '') || ' ' || coalesce(${regulatorDocuments.governs}, '') || ' ' || coalesce(${regulatorDocuments.searchText}, ''))`;
        return tx
          .select({
            id: regulatorDocuments.id,
            issuer: regulatorDocuments.issuer,
            kind: regulatorDocuments.kind,
            title: regulatorDocuments.title,
            reference: regulatorDocuments.reference,
            issuedOn: regulatorDocuments.issuedOn,
            governs: regulatorDocuments.governs,
            filename: regulatorDocuments.filename,
            mimeType: regulatorDocuments.mimeType,
            sizeBytes: regulatorDocuments.sizeBytes,
            status: regulatorDocuments.status,
            snippet: tsQuery ? headline(sql`${regulatorDocuments.searchText}`) : sql<string | null>`null`,
            rank: tsQuery ? sql<number>`ts_rank(${words}, ${tsQuery})` : sql<number>`0`,
          })
          .from(regulatorDocuments)
          .where(
            and(
              options.includeSuperseded ? undefined : eq(regulatorDocuments.status, "current"),
              tsQuery && like
                ? or(sql`${words} @@ ${tsQuery}`, ilike(regulatorDocuments.title, like), ilike(regulatorDocuments.filename, like))
                : undefined,
            ),
          )
          .orderBy(desc(regulatorDocuments.status), regulatorDocuments.title);
      })
    : [];

  // ts_headline returns the start of the text when the match was in the
  // title rather than the body; a passage with no marked word is not a match.
  const matched = (snippet: string | null) => (snippet && snippet.includes(START) ? snippet : null);

  const entries: LibraryEntry[] = [
    ...provider
      .filter((row) => readsAll || isLearnerVisible(row))
      .map((row) => ({
        source: "provider" as const,
        id: row.id,
        // A learner sees everything they may read on their own shelf.
        shelf: readsAll ? shelfFor(row.category) : ("learners" as Shelf),
        kind: null,
        title: row.title,
        facts: [row.reference, row.version, row.effectiveFrom].filter((fact): fact is string => Boolean(fact)),
        note: row.description,
        filename: row.filename,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        status: row.status,
        forLearners: isLearnerVisible(row),
        snippet: matched(row.snippet),
        rank: Number(row.rank),
      })),
    ...regulator.map((row) => ({
      source: "regulator" as const,
      id: row.id,
      shelf: "regulator" as Shelf,
      kind: row.kind,
      title: row.title,
      facts: [row.issuer, row.reference, row.issuedOn].filter((fact): fact is string => Boolean(fact)),
      note: row.governs,
      filename: row.filename,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      status: row.status,
      forLearners: false,
      snippet: matched(row.snippet),
      rank: Number(row.rank),
    })),
  ];

  if (query) entries.sort((a, b) => b.rank - a.rank || a.title.localeCompare(b.title));
  return { entries, shelves, query };
}

/** The file itself, as a download. */
export function fileHref(entry: Pick<LibraryEntry, "source" | "id">): string {
  return entry.source === "regulator" ? `/api/regulator/${entry.id}?download=1` : `/api/library/${entry.id}`;
}

/** How the platform can show a file without downloading it, if it can. */
export function readerKind(mimeType: string, filename: string): "pdf" | "word" | "image" | null {
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType.includes("wordprocessingml") || filename.toLowerCase().endsWith(".docx")) return "word";
  if (["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mimeType)) return "image";
  return null;
}

/**
 * Where a title takes the reader (Roland, 8 December 2026: "if I just
 * quickly want to view something and don't want to have to download it
 * first"): the platform's own reader for PDFs, Word documents and pictures,
 * the file itself for anything else.
 */
export function openHref(entry: Pick<LibraryEntry, "source" | "id" | "mimeType" | "filename">): string {
  return readerKind(entry.mimeType, entry.filename) ? `/library/read/${entry.source}/${entry.id}` : fileHref(entry);
}

/**
 * One document's title and type, for the reader, under the same rules as the
 * list: null when it does not exist or this reader may not see it, which the
 * page answers the same way.
 */
export async function libraryEntryMeta(
  session: AuthenticatedSession,
  source: string,
  id: string,
): Promise<{ title: string; filename: string; mimeType: string; src: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (source === "regulator") {
    if (!session.permissions.includes("regulator:read")) return null;
    const [row] = await withTenant(session.organisationId, (tx) =>
      tx
        .select({ title: regulatorDocuments.title, filename: regulatorDocuments.filename, mimeType: regulatorDocuments.mimeType })
        .from(regulatorDocuments)
        .where(eq(regulatorDocuments.id, id)),
    );
    return row ? { ...row, src: `/api/regulator/${id}` } : null;
  }
  if (source === "provider") {
    const [row] = await withTenant(session.organisationId, (tx) =>
      tx
        .select({
          title: libraryDocuments.title,
          filename: libraryDocuments.filename,
          mimeType: libraryDocuments.mimeType,
          category: libraryDocuments.category,
          visibleToAll: libraryDocuments.visibleToAll,
        })
        .from(libraryDocuments)
        .where(eq(libraryDocuments.id, id)),
    );
    if (!row || !(session.permissions.includes("records:read") || isLearnerVisible(row))) return null;
    return { title: row.title, filename: row.filename, mimeType: row.mimeType, src: `/api/library/${id}` };
  }
  return null;
}

/**
 * A passage split into plain and matched parts, so the page can mark the
 * matched words without ever rendering the document's text as HTML.
 */
export function snippetParts(snippet: string): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  let rest = snippet;
  while (rest.length > 0) {
    const start = rest.indexOf(START);
    if (start === -1) {
      parts.push({ text: rest, hit: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), hit: false });
    const stop = rest.indexOf(STOP, start + START.length);
    if (stop === -1) {
      parts.push({ text: rest.slice(start + START.length), hit: true });
      break;
    }
    parts.push({ text: rest.slice(start + START.length, stop), hit: true });
    rest = rest.slice(stop + STOP.length);
  }
  return parts;
}
