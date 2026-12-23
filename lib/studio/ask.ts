import type { AiProvider } from "../extensions/base";
import type { Ask } from "./build";

/**
 * The studio's question, put to one provider.
 *
 * Every provider answers in its reply, Claude Code included. The studio gives
 * the model no documents to read (the prompt carries the curriculum's own
 * words), so it needs no working directory; asking Claude Code to write its
 * answer to a file instead failed on 15 December 2026, when a permission
 * setting on the machine refused the write and a run in the background had
 * nobody to approve it. The answer was complete and never arrived.
 */
export const REPLY_ONLY =
  "Reply with that JSON object and nothing else. No explanation before it, no commentary after it and no code fence around it. Do not use any tool and do not write a file: your reply is the answer.";

/** The same, for the one kind of request that may read the web. */
export const RESEARCH_REPLY =
  "When your research is done, reply with that JSON object and nothing else. No explanation before it, no commentary after it and no code fence around it. Use no tool but the web search and the web page reader and do not write a file: your reply is the answer.";

/** A whole workbook is a long answer: the reply limit the studio asks for. */
export const STUDIO_MAX_OUTPUT = 64_000;

export function askWith(provider: AiProvider, opts: { token?: string; model?: string; timeoutMs?: number; tenantId?: string } = {}): Ask {
  return async ({ system, prompt }) => {
    const result = await provider.run({
      system,
      prompt: `${prompt}\n\n${REPLY_ONLY}`,
      model: opts.model,
      token: opts.token,
      tenantId: opts.tenantId,
      timeoutMs: opts.timeoutMs ?? 30 * 60_000,
      maxOutputTokens: STUDIO_MAX_OUTPUT,
    });
    if (!result.ok) throw new Error(result.error ?? "The AI extension did not answer.");
    return result.text ?? "";
  };
}
