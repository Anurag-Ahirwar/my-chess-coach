import { Link, Route, Routes } from "react-router";
import { AboutPage } from "./pages/AboutPage";
import { CoachPage } from "./pages/CoachPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PatternsPage } from "./pages/PatternsPage";
import { ReviewPage } from "./pages/ReviewPage";
import { StorageBanner } from "./components/StorageBanner";
import { ThemeSelect } from "./components/ThemeSelect";
import { useApplyTheme } from "./hooks/useApplyTheme";

export function App() {
  useApplyTheme();
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-semibold text-text no-underline">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            Chess Coach
          </Link>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to="/patterns" className="text-sm text-accent underline">
              Patterns
            </Link>
            <Link to="/coach" className="text-sm text-accent underline">
              Coach
            </Link>
            <Link to="/about" className="text-sm text-accent underline">
              About
            </Link>
            <ThemeSelect />
          </div>
        </div>
      </header>
      <StorageBanner />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/review/:gameId" element={<ReviewPage />} />
          <Route path="/patterns" element={<PatternsPage />} />
          <Route path="/coach" element={<CoachPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  );
}
