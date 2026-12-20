"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n";

/**
 * Mark for editing, and the holding folder (Roland, 17 December 2026):
 * "whilst in the pane I want to be able to mark the document to be edited ...
 * these documents must be downloaded to a holding folder from where I can
 * access them with an appropriate programme ... When I'm finished I want the
 * document uploaded back".
 *
 * The same controls in the programme studio and on a programme in the LMS;
 * each passes its own endpoint (GET: a zip of the marked; POST JSON: mark or
 * record them saved out; POST form: the edited files, as `file:<id>`).
 *
 * In Edge and Chrome the browser writes straight into a folder the person
 * picks once (remembered on this computer), in the programme's own folders,
 * and reads the edited copies back from the same places. Elsewhere: a zip of
 * the marked documents, and the edited files chosen by hand.
 */

type Marked = { id: string; name: string; folder: string };

/* The folder API is in Edge and Chrome, not yet in TypeScript's own types. */
type Writable = {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
};
type FileHandle = {
  getFile(): Promise<File>;
  createWritable(): Promise<Writable>;
};
type Dir = {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<Dir>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  queryPermission?(options: { mode: "readwrite" }): Promise<string>;
  requestPermission?(options: { mode: "readwrite" }): Promise<string>;
  name: string;
};
type Picker = (options?: { id?: string; mode?: "readwrite" }) => Promise<Dir>;

const STORE = "roft-holding-folder";

function database(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const open = indexedDB.open(STORE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onerror = () => resolve(null);
    open.onsuccess = () => resolve(open.result);
  });
}

async function remembered(): Promise<Dir | null> {
  const db = await database();
  if (!db) return null;
  return new Promise((resolve) => {
    const get = db.transaction("handles").objectStore("handles").get("folder");
    get.onsuccess = () => resolve((get.result as Dir | undefined) ?? null);
    get.onerror = () => resolve(null);
  });
}

async function remember(dir: Dir): Promise<void> {
  const db = await database();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction("handles", "readwrite");
    tx.objectStore("handles").put(dir, "folder");
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function walk(root: Dir, segments: string[], create: boolean): Promise<Dir> {
  let dir = root;
  for (const segment of segments.filter(Boolean)) dir = await dir.getDirectoryHandle(segment.replace(/[\\/:*?"<>|]/g, "_"), { create });
  return dir;
}

const picker = () => (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: "roft-holding", mode: "readwrite" });
const noSubscription = () => () => {};

/** The tick on a document being read. Keyed by its state, so a refresh shows the truth. */
export function MarkForEditing({ endpoint, fileId, marked }: { endpoint: string; fileId: string; marked: boolean }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [on, setOn] = useState(marked);
  return (
    <label className={`inline-flex cursor-pointer select-none items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${on ? "border-amber-300 bg-amber-50 text-amber-900" : "border-[var(--border)] hover:bg-[var(--border)]/40"}`}>
      <input
        type="checkbox"
        checked={on}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.checked;
          setOn(next);
          start(async () => {
            const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "mark", fileId, marked: next }) });
            // Refused (approved for the LMS, being written): the tick goes back rather than pretend.
            if (!response.ok) setOn(!next);
            router.refresh();
          });
        }}
      />
      {t("hold.mark")}
    </label>
  );
}

/** The marked documents and the two trips to and from the holding folder. */
export function HoldingFolder({ endpoint, programme, marked, fileBase }: { endpoint: string; programme: string; marked: Marked[]; fileBase: string }) {
  const t = useT();
  const router = useRouter();
  const canWrite = useSyncExternalStore(noSubscription, () => "showDirectoryPicker" in window, () => false);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function folder(): Promise<Dir | null> {
    let dir = await remembered();
    if (dir?.requestPermission && (await dir.queryPermission?.({ mode: "readwrite" })) !== "granted") {
      if ((await dir.requestPermission({ mode: "readwrite" })) !== "granted") dir = null;
    }
    if (!dir) {
      dir = await picker();
      await remember(dir);
    }
    setFolderName(dir.name);
    return dir;
  }

  async function choose() {
    try {
      const dir = await picker();
      await remember(dir);
      setFolderName(dir.name);
    } catch {
      /* Cancelled. */
    }
  }

  async function saveOut() {
    setBusy(true);
    setMessage(null);
    try {
      const root = await folder();
      if (!root) return;
      for (const m of marked) {
        const response = await fetch(`${fileBase}/${m.id}`, { credentials: "include" });
        if (!response.ok) throw new Error(m.name);
        const dir = await walk(root, [programme, ...m.folder.split("/")], true);
        const writable = await (await dir.getFileHandle(m.name, { create: true })).createWritable();
        await writable.write(await response.blob());
        await writable.close();
      }
      await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "out", fileIds: marked.map((m) => m.id) }) });
      setMessage(t("hold.saved", { count: marked.length, place: `${root.name}\\${programme}` }));
      router.refresh();
    } catch {
      setMessage(t("hold.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function send(form: FormData, extra: string) {
    const response = await fetch(endpoint, { method: "POST", body: form });
    const result = (await response.json()) as { replaced?: string[]; unchanged?: string[]; refused?: string[]; error?: string };
    // A refusal with a reason says it, rather than a general failure.
    if (response.status === 409 && result.error) {
      setMessage(result.error);
      return;
    }
    if (!response.ok) throw new Error();
    const parts = [
      result.replaced?.length ? t("hold.replaced", { count: result.replaced.length }) : "",
      result.unchanged?.length ? t("hold.unchanged", { count: result.unchanged.length }) : "",
      result.refused?.length ? t("hold.refused", { names: result.refused.join(", ") }) : "",
    ].filter(Boolean);
    setMessage(`${parts.length ? `${parts.join("; ")}.` : t("hold.nothing")}${extra ? ` ${extra}` : ""}`);
    router.refresh();
  }

  async function takeBack() {
    setBusy(true);
    setMessage(null);
    try {
      const root = await folder();
      if (!root) return;
      const form = new FormData();
      const missing: string[] = [];
      for (const m of marked) {
        try {
          const dir = await walk(root, [programme, ...m.folder.split("/")], false);
          form.append(`file:${m.id}`, await (await dir.getFileHandle(m.name)).getFile());
        } catch {
          missing.push(m.name);
        }
      }
      await send(form, missing.length ? t("hold.missing", { names: missing.join(", ") }) : "");
    } catch {
      setMessage(t("hold.readFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function chosenFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      const unknown: string[] = [];
      for (const file of Array.from(files)) {
        const match = marked.find((m) => m.name === file.name);
        if (match) form.append(`file:${match.id}`, file);
        else unknown.push(file.name);
      }
      await send(form, unknown.length ? t("hold.notMarked", { names: unknown.join(", ") }) : "");
    } catch {
      setMessage(t("hold.sendFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-amber-900">{t("hold.title", { count: marked.length })}</h2>
      {!marked.length ? (
        <p className="text-xs text-[var(--muted)]">{t("hold.none")}</p>
      ) : (
        <div className="space-y-2">
          <ul className="space-y-0.5 text-xs">
            {marked.map((m) => (
              <li key={m.id} className="truncate" title={`${m.folder}/${m.name}`}>
                <span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" />
                {m.name}
              </li>
            ))}
          </ul>
          {canWrite ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" disabled={busy} onClick={saveOut} className="rounded-md bg-[var(--brand-primary)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50">
                  {t("hold.save")}
                </button>
                <button type="button" disabled={busy} onClick={takeBack} className="rounded-md border border-[var(--brand-primary)] px-2.5 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--border)]/40 disabled:opacity-50">
                  {t("hold.takeBack")}
                </button>
              </div>
              <p className="text-xs text-[var(--muted)]">
                {folderName ? t("hold.folder", { name: folderName }) : t("hold.chooseFirst")}{" "}
                <button type="button" onClick={choose} className="underline underline-offset-2">
                  {folderName ? t("hold.change") : t("hold.chooseNow")}
                </button>
              </p>
            </>
          ) : (
            <div className="space-y-1.5 text-xs">
              <a href={endpoint} className="inline-block rounded-md bg-[var(--brand-primary)] px-2.5 py-1 font-medium text-white hover:opacity-90">
                {t("hold.zip")}
              </a>
              <label className="block">
                <span className="text-[var(--muted)]">{t("hold.pick")}</span>
                <input type="file" multiple accept=".docx,.xlsx,.pdf,.pptx" disabled={busy} onChange={(event) => void chosenFiles(event.target.files)} className="mt-1 block w-full text-xs" />
              </label>
            </div>
          )}
        </div>
      )}
      {message ? <p className="mt-2 rounded-md bg-sky-50 p-2 text-xs text-sky-900">{message}</p> : null}
    </section>
  );
}
