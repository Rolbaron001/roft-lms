import { requireSession } from "@/lib/request";
import { PermissionDeniedError } from "@/lib/rbac";
import { viewableInBrowser } from "@/lib/regulator-catalogue";
import { readRegulatorDocument, RegulatorLibraryError } from "@/lib/regulator-library";

/**
 * One regulator document (job sheet D119).
 *
 * A PDF or a picture opens in the browser, so it can be read without
 * downloading it first (Roland, 8 December 2026); `?download=1` saves it
 * instead. Anything else (a Word file, a workbook) is always a download,
 * since a browser cannot show it. SVG is never shown inline, because it can
 * carry script; the catalogue's `viewableInBrowser` decides.
 *
 * Inline is safe here where the tenant library is not: these files are
 * loaded only by the platform owner, never by a tenant's user.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const session = await requireSession();
  const download = new URL(request.url).searchParams.has("download");

  try {
    const document = await readRegulatorDocument(session, id);
    const inline = !download && viewableInBrowser(document.mimeType);
    const plain = document.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");

    return new Response(new Uint8Array(document.bytes), {
      headers: {
        "content-type": document.mimeType,
        "content-disposition": `${inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(document.filename)}`,
        "content-length": String(document.bytes.byteLength),
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof RegulatorLibraryError || error instanceof PermissionDeniedError) {
      return new Response("No such document.", { status: 404 });
    }
    throw error;
  }
}
