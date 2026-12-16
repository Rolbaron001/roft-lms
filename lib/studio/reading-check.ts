import type { CheckedReading, ReadingListContent } from "./model";

/**
 * Checks a reading list before it reaches a learner (Roland, 16 December
 * 2026: "if you know AI is a problem, circumvent it, Check the lists").
 *
 * A model asked for sources will write plausible ones that do not exist. So
 * nothing on a list is taken on the model's word:
 *
 * - a link is opened, and kept only if it answers and the page is about what
 *   the entry says it is (enough of the title's words appear on the page);
 * - a book without a link is looked up in Open Library, the Internet
 *   Archive's free public catalogue (no account; only the title and author
 *   are sent), and kept only if a matching title by the named author is
 *   there. Its year and publisher are then the catalogue's, not the model's;
 * - anything else without a link is dropped.
 *
 * What was dropped, and why, is returned so the development notes can say so.
 */

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const STOP = new Set(["the", "and", "for", "with", "from", "into", "your", "their", "this", "that", "south", "africa", "african", "guide", "introduction", "edition"]);

/** The words of a title worth looking for: four letters or more, not common words. */
export function significantWords(title: string): string[] {
  return [...new Set(title.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)))];
}

/** Enough of the title's words are in the text: two, or all of them when there are fewer. */
export function mentions(text: string, title: string): boolean {
  const words = significantWords(title);
  if (!words.length) return false;
  const lower = text.toLowerCase();
  const found = words.filter((w) => lower.includes(w)).length;
  return found >= Math.min(2, words.length);
}

async function readPage(fetchFn: Fetch, url: string): Promise<{ ok: boolean; text: string; finalUrl: string; reason?: string }> {
  if (!/^https:\/\//i.test(url)) return { ok: false, text: "", finalUrl: url, reason: "not an https link" };
  try {
    const response = await fetchFn(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; ProgrammeStudio link check)", accept: "text/html,application/pdf;q=0.9,*/*;q=0.5" },
    });
    if (!response.ok) return { ok: false, text: "", finalUrl: url, reason: `the page answered ${response.status}` };
    const type = response.headers.get("content-type") ?? "";
    const bytes = new Uint8Array(await response.arrayBuffer()).slice(0, 400_000);
    // A PDF's own text is compressed; its link answering is the check, and
    // the title is looked for in the address instead.
    const text = /pdf/i.test(type) ? decodeURIComponent(response.url || url) : new TextDecoder().decode(bytes).replace(/<[^>]+>/g, " ");
    return { ok: true, text, finalUrl: response.url || url };
  } catch (err) {
    return { ok: false, text: "", finalUrl: url, reason: `it could not be opened (${(err as Error).name})` };
  }
}

type OpenLibraryDoc = { title?: string; author_name?: string[]; first_publish_year?: number; publisher?: string[]; key?: string };

async function findBook(fetchFn: Fetch, title: string, author: string): Promise<OpenLibraryDoc | null> {
  const surname = author.split(/[,;&]| and /)[0].trim().split(/\s+/).pop() ?? "";
  const query = new URLSearchParams({ title, limit: "10", fields: "title,author_name,first_publish_year,publisher,key" });
  if (surname) query.set("author", surname);
  try {
    const response = await fetchFn(`https://openlibrary.org/search.json?${query}`, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "ProgrammeStudio reading-list check" } });
    if (!response.ok) return null;
    const body = (await response.json()) as { docs?: OpenLibraryDoc[] };
    return (
      (body.docs ?? []).find(
        (d) => d.title && mentions(d.title, title) && mentions(title, d.title) && (!surname || (d.author_name ?? []).some((a) => a.toLowerCase().includes(surname.toLowerCase()))),
      ) ?? null
    );
  } catch {
    return null;
  }
}

export async function checkReadingList(list: ReadingListContent, fetchFn: Fetch = fetch): Promise<{ kept: CheckedReading[]; dropped: string[] }> {
  const kept: CheckedReading[] = [];
  const dropped: string[] = [];
  for (const item of list.items) {
    if (item.url) {
      const page = await readPage(fetchFn, item.url);
      if (!page.ok) {
        dropped.push(`"${item.title}": ${page.reason}.`);
        continue;
      }
      if (!mentions(page.text, item.title)) {
        dropped.push(`"${item.title}": the page at ${item.url} is not about it.`);
        continue;
      }
      kept.push({ ...item, url: page.finalUrl, checked: `Link opened and matched, ${new Date().toISOString().slice(0, 10)}` });
      continue;
    }
    if (item.kind === "book" || item.kind === "standard") {
      const found = await findBook(fetchFn, item.title, item.author);
      if (!found) {
        dropped.push(`"${item.title}"${item.author ? ` by ${item.author}` : ""}: not found in Open Library.`);
        continue;
      }
      kept.push({
        ...item,
        title: found.title ?? item.title,
        author: found.author_name?.join(", ") ?? item.author,
        year: found.first_publish_year ? String(found.first_publish_year) : "",
        publisher: found.publisher?.[0] ?? "",
        url: found.key ? `https://openlibrary.org${found.key}` : "",
        checked: "Found in Open Library; details as catalogued",
      });
      continue;
    }
    dropped.push(`"${item.title}": no link to check.`);
  }
  return { kept, dropped };
}
