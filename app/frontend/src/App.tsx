import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./hooks/useTheme";
import { PlayerProvider } from "./hooks/usePlayer";
import { TranscribeTasksProvider } from "./lib/transcribe-store";
import AppShell from "./layout/AppShell";
import NativeBackHandler from "./components/NativeBackHandler";
import { initDatabaseIfNeeded } from "./lib/dict";
import { requestPersistentStorage } from "./lib/data-guard";
import ChatPage from "./pages/ChatPage";
import ChatRoomPage from "./pages/ChatRoomPage";
import TranslatePracticePage from "./pages/TranslatePracticePage";
import ClipsPage from "./pages/ClipsPage";
import DictationPage from "./pages/DictationPage";
import DownloadPage from "./pages/DownloadPage";
import FavoritesPage from "./pages/FavoritesPage";
import InboxPage from "./pages/InboxPage";
import ListeningPage from "./pages/ListeningPage";
import NotFoundPage from "./pages/NotFoundPage";
import PlayerPage from "./pages/PlayerPage";
import SettingsPage from "./pages/SettingsPage";
import StatsPage from "./pages/StatsPage";
import StudyPage from "./pages/StudyPage";
import WordsPage from "./pages/WordsPage";
import WrongBookPage from "./pages/WrongBookPage";

type InitState = { state: "loading" | "ready" | "error"; step?: string; error?: string };

export default function App() {
  const [init, setInit] = useState<InitState>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    // S2.5b（T04b-01）：启动即请求持久化存储，不阻塞初始化；失败静默（设置页如实展示状态）
    void requestPersistentStorage().catch(() => undefined);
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
      <PlayerProvider>
        <TranscribeTasksProvider>
          {/* S6.5：Android 返回键（一级页退出 / 子页返回；浏览器无副作用） */}
          <NativeBackHandler />
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<Navigate to="/words" replace />} />
              <Route path="/words" element={<WordsPage />} />
              <Route path="/words/study" element={<StudyPage />} />
              <Route path="/words/stats" element={<StatsPage />} />
              <Route path="/words/favorites" element={<FavoritesPage />} />
              <Route path="/words/inbox" element={<InboxPage />} />
              <Route path="/words/wrongbook" element={<WrongBookPage />} />
              <Route path="/listening" element={<ListeningPage />} />
              <Route path="/listening/player/:id" element={<PlayerPage />} />
              <Route path="/listening/dictation/:id" element={<DictationPage />} />
              <Route path="/listening/clips" element={<ClipsPage />} />
              <Route path="/listening/download" element={<DownloadPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/chat/translate" element={<TranslatePracticePage />} />
              <Route path="/chat/:scene" element={<ChatRoomPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </TranscribeTasksProvider>
      </PlayerProvider>
    </ThemeProvider>
  );
}
