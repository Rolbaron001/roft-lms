import { readOfficeText } from "./office";

/**
 * The words inside a library document, kept so the library can be searched by
 * what a document says and not only by its title (Roland, 8 December 2026:
 * "Should there not be a document search function?").
 *
 * PDFs, Word documents and PowerPoint decks are read; plain text and CSV are
 * decoded. Anything else (a workbook, a picture) gives an empty string, and so
 * does a scanned PDF, which has pictures of words rather than words: those are
 * still found by title, reference and description.
 *
 * Never throws. A document that cannot be read is still filed; it is just not
 * searchable by its contents.
 */

/** Enough for the longest QCTO policy several times over. */
const MAX_CHARACTERS = 400_000;

export async function searchableText(filename: string, bytes: Uint8Array): Promise<string> {
  const lower = filename.toLowerCase();
  try {
    let text = "";
    if (lower.endsWith(".pdf") || lower.endsWith(".docx") || lower.endsWith(".pptx")) {
      text = await readOfficeText(filename, bytes);
    } else if (lower.endsWith(".txt") || lower.endsWith(".csv") || lower.endsWith(".md")) {
      text = new TextDecoder().decode(bytes);
    }
    // Postgres text cannot hold a NUL; the dot leaders of a table of contents
    // ("Appeals ........ 22") would be quoted back as rows of dots; runs of
    // white space only bloat it.
    return text
      .replace(/\u0000/g, "")
      .replace(/[.·…_\-]{4,}/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX_CHARACTERS);
  } catch {
    return "";
  }
}
