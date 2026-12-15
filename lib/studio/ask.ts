import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProvider } from "../extensions/base";
import type { Ask } from "./build";

/**
 * The studio's question, put to one provider.
 *
 * The same sentence cannot serve Claude Code and Gemini (AI-EXTENSION.md,
 * `writesFiles`): Claude Code answers by writing a file in a working
 * directory it is given, Gemini answers in its reply. This is the one place
 * that knows the difference; everything above it asks for JSON and gets text.
 */
export function askWith(provider: AiProvider, opts: { token?: string; model?: string; timeoutMs?: number; tenantId?: string } = {}): Ask {
  return async ({ system, prompt }) => {
    const workdir = provider.writesFiles ? await mkdtemp(join(tmpdir(), "studio-")) : undefined;
    try {
      const result = await provider.run({
        system,
        prompt: `${prompt}\n\n${
          provider.writesFiles
            ? "Write your answer to a file called answer.json in this directory. Write nothing else, and do not summarise it in your reply: the file is the answer."
            : "Reply with that JSON object and nothing else. No explanation before it, no commentary after it and no code fence around it."
        }`,
        model: opts.model,
        token: opts.token,
        tenantId: opts.tenantId,
        timeoutMs: opts.timeoutMs ?? 30 * 60_000,
        workdir,
      });
      if (!result.ok) throw new Error(result.error ?? "The AI extension did not answer.");
      if (workdir) {
        const file = await readFile(join(workdir, "answer.json"), "utf8").catch(() => null);
        if (file) return file;
      }
      return result.text ?? "";
    } finally {
      if (workdir) await rm(workdir, { recursive: true, force: true }).catch(() => {});
    }
  };
}
