import JSZip from "jszip";
import { requirePermission } from "@/lib/request";
import { folderOf } from "@/lib/programme-filing";
import { markProgrammeFile, programmeFiles, takeBackProgrammeFiles } from "@/lib/programme-files";
import { readProgrammeDocument } from "@/lib/programme-documents";

/**
 * A programme's holding folder, on the LMS side (D138, 17 December 2026):
 * mark a document for editing, take the edited copies back as corrected
 * versions, and a zip of the marked ones in their folders for a browser that
 * cannot write to a folder itself.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("qualification:manage");
  try {
    if ((request.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await request.json()) as { action?: string; fileId?: string; marked?: boolean };
      if (body.action === "mark" && body.fileId) await markProgrammeFile(session, id, body.fileId, Boolean(body.marked));
      // Saved out: nothing is recorded on this side; the mark stays until the corrected version comes back.
      else if (body.action !== "out") return Response.json({ error: "Nothing to do." }, { status: 400 });
      return Response.json({ ok: true });
    }
    const form = await request.formData();
    const uploads: { fileId: string; name: string; bytes: Uint8Array }[] = [];
    for (const [field, value] of form.entries()) {
      if (!field.startsWith("file:") || typeof value === "string") continue;
      uploads.push({ fileId: field.slice(5), name: value.name, bytes: new Uint8Array(await value.arrayBuffer()) });
    }
    return Response.json(await takeBackProgrammeFiles(session, id, uploads));
  } catch {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("qualification:manage");
  const found = await programmeFiles(session, id).catch(() => null);
  if (!found) return new Response("Not found.", { status: 404 });
  const root = `${found.saqaId ?? ""} ${found.title}`.trim();
  const zip = new JSZip();
  for (const f of found.files.filter((file) => file.markedAt)) {
    const file = await readProgrammeDocument(session, f.id).catch(() => null);
    if (file) zip.file(`${root}/${folderOf(found.tree, f.id) ?? ""}/${f.filename}`, file.bytes);
  }
  return new Response(new Uint8Array(await zip.generateAsync({ type: "uint8array" })), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${`${root} - to edit.zip`.replace(/["\\]/g, "")}"`,
      "cache-control": "private, no-store",
    },
  });
}
