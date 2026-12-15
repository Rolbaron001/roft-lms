import { requireSession } from "@/lib/request";
import { studioZip } from "@/lib/studio/projects";

/** Every document of a studio programme, as the folder it would be uploaded as (D133). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const zip = await studioZip(session, id).catch(() => null);
  if (!zip) return new Response("Not found.", { status: 404 });
  return new Response(new Uint8Array(zip.bytes), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${zip.name.replace(/["\\]/g, "")}"`,
      "cache-control": "private, no-store",
    },
  });
}
