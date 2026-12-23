/**
 * A piece of a programme by its name, as the person watching a build reads it
 * (Roland, 21 December 2026: "A user becomes concerned that things have
 * stalled, because the status isn't keeping track of the progress properly").
 * Imports nothing, so the page's own components can use it.
 */
export function pieceName(key: string): string {
  const k = key.replace(/-again$/, "");
  let m: RegExpExecArray | null;
  if (k === "study-units") return "the study units";
  if ((m = /^ld-(\d+)$/.exec(k))) return `the learning design for study unit ${m[1]}, with research`;
  if ((m = /^read-(.+)$/.exec(k))) return `nothing yet: reading ${m[1]} in the curriculum`;
  if ((m = /^(.+)-fix$/.exec(k))) return `corrections to ${pieceName(m[1])}`;
  if ((m = /^wb-(\d+)-extra$/.exec(k))) return `workbook ${m[1]}, the topics it missed`;
  if ((m = /^wb-(\d+)$/.exec(k))) return `workbook ${m[1]}`;
  if ((m = /^sa-(\d+)-v(\d)$/.exec(k))) return `the summative assessment for study unit ${m[1]}, version ${m[2]}`;
  if (k === "hb-front") return "the handbook's front matter";
  if ((m = /^hb-(.+)-extra$/.exec(k))) return `the handbook for ${m[1]}, the topics it missed`;
  if ((m = /^hb-(.+)$/.exec(k))) return `the handbook for ${m[1]}`;
  if ((m = /^fp-(.+)$/.exec(k))) return `the facilitation plan for lecture ${m[1]}`;
  if ((m = /^ho-(\d+)$/.exec(k))) return `the handouts for study unit ${m[1]}`;
  if ((m = /^rl-(\d+)$/.exec(k))) return `the reading list for study unit ${m[1]}`;
  if ((m = /^fisa-v(\d)-(written|practical)$/.exec(k))) return `the FISA ${m[2]} paper, version ${m[1]}`;
  if (k === "mock-eisa") return "the Mock EISA";
  return k;
}

/** "4 min", "50 seconds", "1 h 12 min": how long, in words that fit a line. */
export function howLong(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} seconds`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}
