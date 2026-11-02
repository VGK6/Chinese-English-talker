import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./hooks/useTheme";
import AppShell from "./layout/AppShell";
import { initDatabaseIfNeeded } from "./lib/dict";
import ChatPage from "./pages/ChatPage";
import FavoritesPage from "./pages/FavoritesPage";
import InboxPage from "./pages/InboxPage";
import ListeningPage from "./pages/ListeningPage";
import NotFoundPage from "./pages/NotFoundPage";
import SettingsPage from "./pages/SettingsPage";
import StatsPage from "./pages/StatsPage";
import StudyPage from "./pages/StudyPage";
import WordsPage from "./pages/WordsPage";

type InitState = { state: "loading" | "ready" | "error"; step?: string; error?: string };

export default function App() {
  const [init, setInit] = useState<InitState>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    initDatabaseIfNeeded((step) => {
      if (alive) setInit((prev) => ({ ...prev, state: "loading", step }));
    })
      .then(() => {
        if (alive) setInit({ state: "ready" });
      })
      .catch((err) => {
        if (alive) setInit({ state: "error", error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      alive = false;
    };
  }, []);

  if (init.state !== "ready") {
    return (
      <ThemeProvider>
        <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center text-text">
          {init.state === "loading" ? (
            <>
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
              <p className="text-sm text-muted">{init.step ?? "正在初始化词库…"}</p>
            </>
          ) : (
            <>
              <p className="text-sm text-danger">初始化失败：{init.error}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg"
              >
                重新加载
              </button>
            </>
          )}
        </div>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/words" replace />} />
          <Route path="/words" element={<WordsPage />} />
          <Route path="/words/study" element={<StudyPage />} />
          <Route path="/words/stats" element={<StatsPage />} />
          <Route path="/words/favorites" element={<FavoritesPage />} />
          <Route path="/words/inbox" element={<InboxPage />} />
          <Route path="/listening" element={<ListeningPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ThemeProvider>
  );
}
