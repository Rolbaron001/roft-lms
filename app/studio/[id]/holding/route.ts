import JSZip from "jszip";
import { requireSession } from "@/lib/request";
import { fileTree, folderOf } from "@/lib/programme-filing";
import { getProject, markForEditing, markedOut, studioFile, StudioError, takeBackEdited } from "@/lib/studio/projects";

/**
 * The holding folder's server side (Roland, 17 December 2026): mark a
 * document for editing, record that the marked ones were saved out, take the
 * edited copies back. A zip of the marked documents, in their folders, for a
 * browser that cannot write to a folder itself.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  try {
    if ((request.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await request.json()) as { action?: string; fileId?: string; marked?: boolean; fileIds?: string[] };
      if (body.action === "mark" && body.fileId) await markForEditing(session, id, body.fileId, Boolean(body.marked));
      else if (body.action === "out" && Array.isArray(body.fileIds)) await markedOut(session, id, body.fileIds.filter((f) => typeof f === "string"));
      else return Response.json({ error: "Nothing to do." }, { status: 400 });
      return Response.json({ ok: true });
    }
    const form = await request.formData();
    const uploads: { fileId: string; name: string; bytes: Uint8Array }[] = [];
    for (const [field, value] of form.entries()) {
      if (!field.startsWith("file:") || typeof value === "string") continue;
      uploads.push({ fileId: field.slice(5), name: value.name, bytes: new Uint8Array(await value.arrayBuffer()) });
    }
    return Response.json(await takeBackEdited(session, id, uploads));
  } catch (error) {
    // A refusal says why (approved for the LMS, being written); anything else stays a plain "not found".
    if (error instanceof StudioError) return Response.json({ error: error.message }, { status: 409 });
    return Response.json({ error: "Not found." }, { status: 404 });
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const found = await getProject(session, id).catch(() => null);
  if (!found) return new Response("Not found.", { status: 404 });
  const tree = fileTree(found.files.map((f) => ({ id: f.id, path: f.path, kind: f.kind })));
  const marked = found.files.filter((f) => f.markedAt);
  const zip = new JSZip();
  const root = `${found.project.saqaId ?? ""} ${found.project.title}`.trim();
  for (const f of marked) {
    const file = await studioFile(session, id, f.id);
    if (file) zip.file(`${root}/${folderOf(tree, f.id) ?? ""}/${file.name}`, file.bytes);
  }
  await markedOut(session, id, marked.map((f) => f.id));
  return new Response(new Uint8Array(await zip.generateAsync({ type: "uint8array" })), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${`${root} - to edit.zip`.replace(/["\\]/g, "")}"`,
      "cache-control": "private, no-store",
    },
  });
}
