import { useEffect, useState } from "react";
import { useGames } from "@/app/games";
import { useStorageStatus } from "@/app/storage";
import { Button, Card } from "../components/primitives";
import { ChessComImport } from "../components/home/ChessComImport";
import { GameList } from "../components/home/GameList";
import { PgnImport } from "../components/home/PgnImport";

const LATEST_GAMES = 20;

export function HomePage() {
  const order = useGames((state) => state.order);
  const byId = useGames((state) => state.byId);
  const listLoaded = useGames((state) => state.listLoaded);
  const listSlow = useGames((state) => state.listSlow);
  const loadAll = useGames((state) => state.loadAll);
  const storageMode = useStorageStatus((state) => state.mode);
  const unsaved = useGames((state) => state.unsaved);
  const unsavedStates = order.map((id) => unsaved[id]);
  const allGames = order.map((id) => byId[id]).filter((game) => game !== undefined);
  // Batch analysis can save up to 200 games: list the latest ones and let the rest be shown on request.
  const [showAll, setShowAll] = useState(false);
  const games = showAll ? allGames : allGames.slice(0, LATEST_GAMES);

  useEffect(() => {
    if (!listLoaded) void loadAll();
  }, [listLoaded, loadAll]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Review a game</h1>
        <p className="mt-1 text-muted">Import a game from Chess.com or paste a PGN, then step through it move by move.</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <ChessComImport />
        <PgnImport />
      </div>
      {listSlow && !listLoaded && (
        <p className="text-sm text-muted" role="status" data-testid="list-slow">
          Browser storage isn't answering yet, so your saved games aren't listed. They appear as soon as it answers.
        </p>
      )}
      {games.length > 0 && (
        <Card title="Your games">
          <GameList games={games} label="Your games" />
          {allGames.length > LATEST_GAMES && (
            <Button className="mt-2" onClick={() => setShowAll((value) => !value)}>
              {showAll ? `Show only the latest ${LATEST_GAMES}` : `Show all ${allGames.length} games`}
            </Button>
          )}
          <p className="mt-2 text-sm text-muted">
            {storageMode === "memory"
              ? "Saving isn't available in this browser, so these games are kept until you close the tab."
              : unsavedStates.includes("saving")
                ? "Still saving… don't close or reload this tab yet."
                : unsavedStates.includes("failed")
                  ? "Some of these games couldn't be saved and may be gone after you close or reload this tab."
                  : "Saved in this browser."}
          </p>
        </Card>
      )}
    </div>
  );
}
