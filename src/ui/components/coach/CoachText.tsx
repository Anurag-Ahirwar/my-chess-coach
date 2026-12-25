import { Fragment, useMemo } from "react";
import { tokenize } from "@/core/coach/tokens";
import type { CatalogueView } from "@/core/coach/types";

/**
 * Renders a coach text (AI or template) in one place: [[m:ID]] becomes a move chip with its move number,
 * [[sq:e4]] a highlighted square name. A text that does not parse is shown as plain words with its
 * tokens removed, never as raw markup.
 */
export function CoachText({
  text,
  catalogue,
  onMove,
  onSquare,
}: {
  text: string;
  catalogue: ReadonlyMap<string, CatalogueView>;
  /** Shows the catalogue move on the board. */
  onMove: (view: CatalogueView) => void;
  onSquare?: (square: string | undefined) => void;
}) {
  const parts = useMemo(() => {
    const result = tokenize(text);
    return result.ok ? result.parts : [{ kind: "text" as const, text: text.replace(/\[\[[^\]]*\]\]?/g, "") }];
  }, [text]);
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind === "text") return <Fragment key={i}>{part.text}</Fragment>;
        if (part.kind === "square") {
          return (
            <span
              key={i}
              className="rounded bg-surface-2 px-1 font-mono"
              onMouseEnter={() => onSquare?.(part.square)}
              onMouseLeave={() => onSquare?.(undefined)}
            >
              {part.square}
            </span>
          );
        }
        const view = catalogue.get(part.id);
        if (!view) return <Fragment key={i}>…</Fragment>;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onMove(view)}
            title="Show this move on the board"
            className="mx-0.5 rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-sm text-text hover:bg-surface"
          >
            {view.label}
          </button>
        );
      })}
    </>
  );
}
