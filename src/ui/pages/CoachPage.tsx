import { useEffect, useState } from "react";
import { estimateCost, startOfMonth, totalUsage, type UsageTotals } from "@/app/coach/usage";
import { maskKey, useCoachKey } from "@/app/coach/keyStore";
import { usePreferences, type Preferences } from "@/app/prefs";
import { getRepositories } from "@/app/storage";
import { DEFAULT_GEMINI_MODEL, GEMINI_ORIGIN } from "@/infra/llm/gemini";
import { Button, Card } from "../components/primitives";

const LEVELS: { value: Preferences["coachLevel"]; name: string; help: string }[] = [
  { value: "beginner", name: "Beginner", help: "Plain words, one idea at a time" },
  { value: "intermediate", name: "Intermediate", help: "Threats, activity and the opponent's idea" },
  { value: "advanced", name: "Advanced", help: "Variations and positional trade-offs" },
];

/** Coach settings: the player's own Gemini key, the wording level, what is sent and what it cost. */
export function CoachPage() {
  const prefs = usePreferences();
  const { apiKey, remembered, setKey, clearKey } = useCoachKey();
  const [draft, setDraft] = useState("");
  const [remember, setRemember] = useState(remembered);
  const [month, setMonth] = useState<UsageTotals | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void getRepositories()
      .then((repos) => repos.usage.since(startOfMonth(Date.now())))
      .then((records) => live && setMonth(totalUsage(records)))
      .catch(() => live && setMonth(undefined));
    return () => {
      live = false;
    };
  }, [apiKey]);

  const cost = month ? estimateCost(month, prefs.priceInPerMillion, prefs.priceOutPerMillion) : undefined;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Coach settings</h1>
      <p className="text-sm text-muted">
        The app explains your games without any AI. If you want the explanations worded by an AI, you can add your own Google Gemini key. The AI only rewords what the
        engine found; every move it mentions is checked against the engine's lines, and a text that fails the checks is replaced by the built-in explanation.
      </p>

      <Card title="Your Gemini key">
        <form
          className="flex flex-col gap-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) setKey(draft, remember);
            setDraft("");
          }}
        >
          {apiKey ? (
            <p role="status" data-testid="key-status">
              A key is set (<span className="font-mono">{maskKey(apiKey)}</span>).{" "}
              {remembered ? "It is kept in this browser." : "It is kept in memory only and is gone when you close the tab."}
            </p>
          ) : (
            <p role="status" data-testid="key-status">No key is set. The app works fully without one.</p>
          )}
          <label className="flex flex-col gap-1">
            <span className="font-medium">{apiKey ? "Replace the key" : "Paste your key"}</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="min-h-10 rounded-md border border-border bg-surface px-3 font-mono"
              data-testid="key-input"
            />
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="mt-1" data-testid="remember-key" />
            <span>
              Remember the key in this browser. Anyone who uses this browser profile could read it. Leave this off on a shared computer.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={draft.trim() === ""} data-testid="save-key">
              Use this key
            </Button>
            {apiKey && (
              <Button
                onClick={() => {
                  clearKey();
                  setRemember(false);
                }}
                data-testid="remove-key"
              >
                Remove the key
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">
            The key is sent only to Google, in a request header, and never appears in a prompt, a log or an export. You can make a key at Google AI Studio.
          </p>
        </form>
      </Card>

      <Card title="How the coach talks">
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="sr-only">Level</legend>
          {LEVELS.map((level) => (
            <label key={level.value} className="flex items-start gap-2">
              <input type="radio" name="coach-level" checked={prefs.coachLevel === level.value} onChange={() => prefs.update({ coachLevel: level.value })} className="mt-1" />
              <span>
                <span className="font-medium">{level.name}</span>: {level.help}
              </span>
            </label>
          ))}
        </fieldset>
        <label className="mt-3 flex flex-col gap-1 text-sm">
          <span className="font-medium">Gemini model</span>
          <input
            type="text"
            value={prefs.geminiModel}
            onChange={(event) => prefs.update({ geminiModel: event.target.value })}
            onBlur={() => prefs.geminiModel.trim() === "" && prefs.update({ geminiModel: DEFAULT_GEMINI_MODEL })}
            className="min-h-10 rounded-md border border-border bg-surface px-3 font-mono"
            data-testid="model-input"
          />
          <span className="text-xs text-muted">Google renames its models from time to time. If requests fail with "model not found", change this to a current model name.</span>
        </label>
      </Card>

      <Card title="What is sent">
        <div className="flex flex-col gap-2 text-sm">
          <p>
            Only when you press an AI button, the app sends one request to <span className="font-mono">{GEMINI_ORIGIN}</span> containing the engine's facts about one move (or
            the key moments of one game): the position, the played, best and refuting moves, the tags the app found and the level. Before the first request the app shows you the exact
            text.
          </p>
          <p>
            It never sends player names, your Chess.com username, PGN headers or comments, clocks, or any other game. Google's terms for the key you use decide how Google handles
            the request.
          </p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={prefs.coachConsent} onChange={(event) => prefs.update({ coachConsent: event.target.checked })} className="mt-1" data-testid="consent" />
            <span>Don't ask me to confirm before each first request (I have seen what is sent).</span>
          </label>
        </div>
      </Card>

      <Card title="Usage this month">
        <div className="flex flex-col gap-2 text-sm" data-testid="usage">
          {month ? (
            <p>
              {month.calls} {month.calls === 1 ? "request" : "requests"} ({month.failed} failed): {month.inputTokens.toLocaleString("en-US")} tokens in, {month.outputTokens.toLocaleString("en-US")}{" "}
              tokens out.
              {cost !== undefined && ` Estimated cost: about $${cost.toFixed(4)}.`}
            </p>
          ) : (
            <p className="text-muted">No usage recorded.</p>
          )}
          <div className="flex flex-wrap gap-3">
            <PriceField label="Price per million input tokens ($)" value={prefs.priceInPerMillion} onChange={(value) => prefs.update({ priceInPerMillion: value })} />
            <PriceField label="Price per million output tokens ($)" value={prefs.priceOutPerMillion} onChange={(value) => prefs.update({ priceOutPerMillion: value })} />
          </div>
          <p className="text-xs text-muted">Enter the prices from Google's price list for your model to see an estimate; the app does not know them. A cached text costs nothing.</p>
        </div>
      </Card>
    </div>
  );
}

function PriceField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span>{label}</span>
      <input
        type="number"
        min={0}
        step="0.01"
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(Number.isFinite(next) && next >= 0 ? next : 0);
        }}
        className="min-h-10 w-40 rounded-md border border-border bg-surface px-3"
      />
    </label>
  );
}
