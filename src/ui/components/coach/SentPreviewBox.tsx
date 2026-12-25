import type { SentPreview } from "@/app/coach/coachStore";
import { Button } from "../primitives";

/** Exactly what a request sends, and to whom (design §13). With buttons it is the one-time confirmation. */
export function SentPreviewBox({ preview, onConfirm, onCancel }: { preview: SentPreview; onConfirm?: () => void; onCancel?: () => void }) {
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-border bg-surface-2 p-3 text-xs" data-testid="sent-preview">
      <p>
        This is sent to <strong>{preview.provider}</strong> ({preview.model}) at <span className="font-mono break-all">{preview.endpoint}</span>, with your own key. Nothing else
        is sent: no player names, no Chess.com username, no PGN headers or comments, no other games.
      </p>
      <details>
        <summary className="cursor-pointer">The instructions</summary>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono">{preview.system}</pre>
      </details>
      <details open>
        <summary className="cursor-pointer">The facts</summary>
        <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono" data-testid="sent-facts">{preview.user}</pre>
      </details>
      {onConfirm && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onConfirm} data-testid="confirm-send">
            Send to Google Gemini
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      )}
    </div>
  );
}
