import { requireSession } from "@/lib/request";
import { studioFile } from "@/lib/studio/projects";

/** One document from the programme studio, as an attachment (D133). Not found for anybody without the grant. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  const session = await requireSession();
  const file = await studioFile(session, id, fileId).catch(() => null);
  if (!file) return new Response("Not found.", { status: 404 });
  const type = file.name.endsWith(".xlsx")
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : file.name.endsWith(".pdf")
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename="${file.name.replace(/["\\]/g, "")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
