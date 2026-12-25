/**
 * CoachText: plain text with two kinds of inline reference (design §6): [[m:ID]] for a move of the
 * catalogue and [[sq:e4]] for a square. Nothing else in a text counts as a reference.
 */

export type TextPart =
  | { kind: "text"; text: string }
  | { kind: "move"; id: string }
  | { kind: "square"; square: string };

export type TokenizeResult = { ok: true; parts: TextPart[] } | { ok: false; error: string };

const SQUARE = /^[a-h][1-8]$/;
const MOVE_ID = /^(P|[BR][1-9]\d?|A1|k\d{1,3}\.(P|B1|R1))$/;

/** Splits a text into parts; a malformed token (unknown kind, bad syntax, unclosed brackets) is an error. */
export function tokenize(text: string): TokenizeResult {
  const parts: TextPart[] = [];
  let rest = text;
  while (rest.length > 0) {
    const open = rest.indexOf("[[");
    if (open === -1) {
      if (rest.includes("]]")) return { ok: false, error: `Stray "]]" in the text.` };
      parts.push({ kind: "text", text: rest });
      break;
    }
    const before = rest.slice(0, open);
    if (before.includes("]]")) return { ok: false, error: `Stray "]]" in the text.` };
    if (before) parts.push({ kind: "text", text: before });
    const close = rest.indexOf("]]", open + 2);
    if (close === -1) return { ok: false, error: `Unclosed token "${rest.slice(open, open + 12)}".` };
    const body = rest.slice(open + 2, close);
    if (body.includes("[[")) return { ok: false, error: `Nested token in "[[${body.slice(0, 12)}".` };
    const colon = body.indexOf(":");
    const kind = colon === -1 ? body : body.slice(0, colon);
    const value = colon === -1 ? "" : body.slice(colon + 1);
    if (kind === "m") {
      if (!MOVE_ID.test(value)) return { ok: false, error: `Malformed move token "[[${body}]]".` };
      parts.push({ kind: "move", id: value });
    } else if (kind === "sq") {
      if (!SQUARE.test(value)) return { ok: false, error: `Malformed square token "[[${body}]]".` };
      parts.push({ kind: "square", square: value });
    } else {
      return { ok: false, error: `Unknown token kind in "[[${body.slice(0, 20)}]]".` };
    }
    rest = rest.slice(close + 2);
  }
  return { ok: true, parts };
}

/** The text with its tokens removed (replaced by a neutral word), for the notation and number scans. */
export function stripTokens(parts: readonly TextPart[]): string {
  return parts.map((p) => (p.kind === "text" ? p.text : p.kind === "move" ? "◆" : "◇")).join("");
}
