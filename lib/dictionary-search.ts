/**
 * Searching the dictionary (Heidi, 3 December 2026): "credits" listed
 * whatever happened to mention credits before the entry for Credit itself.
 * A search now treats singular and plural as the same word and ranks what it
 * finds: the term itself, then terms that start with it, then terms with a
 * word that starts with it, then terms containing it, then definitions.
 * Alphabetical within each rank. Imports nothing, so the browser can use it.
 */

export type Searchable = { term: string; abbreviation?: string | null; definition: string };

/** The word as typed, with its singular and plural. */
export function wordForms(needle: string): string[] {
  const word = needle.trim().toLowerCase();
  if (!word) return [];
  const forms = new Set([word]);
  if (word.endsWith("ies") && word.length > 4) forms.add(`${word.slice(0, -3)}y`);
  else if (/(s|x|z|ch|sh)es$/.test(word)) forms.add(word.slice(0, -2));
  else if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) forms.add(word.slice(0, -1));
  if (word.endsWith("y") && !/[aeiou]y$/.test(word)) forms.add(`${word.slice(0, -1)}ies`);
  else if (/(s|x|z|ch|sh)$/.test(word)) forms.add(`${word}es`);
  else if (!word.endsWith("s")) forms.add(`${word}s`);
  return [...forms];
}

/** Lower is better; null when the entry does not match at all. */
export function rankEntry(entry: Searchable, forms: string[]): number | null {
  const term = entry.term.toLowerCase();
  const abbreviation = (entry.abbreviation ?? "").toLowerCase();
  const words = term.split(/[^a-z0-9]+/).filter(Boolean);
  const any = (test: (form: string) => boolean) => forms.some(test);
  if (any((f) => term === f || abbreviation === f)) return 0;
  if (any((f) => term.startsWith(f))) return 1;
  if (any((f) => words.some((w) => w.startsWith(f)))) return 2;
  if (any((f) => term.includes(f) || abbreviation.includes(f))) return 3;
  if (any((f) => entry.definition.toLowerCase().includes(f))) return 4;
  return null;
}

/** The entries that match, best first. With no search, the list as given. */
export function searchEntries<T extends Searchable>(entries: T[], needle: string): T[] {
  const forms = wordForms(needle);
  if (!forms.length) return entries;
  return entries
    .map((entry) => ({ entry, rank: rankEntry(entry, forms) }))
    .filter((one): one is { entry: T; rank: number } => one.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.entry.term.localeCompare(b.entry.term, "en-GB"))
    .map((one) => one.entry);
}
