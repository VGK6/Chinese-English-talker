import { Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./hooks/useTheme";
import AppShell from "./layout/AppShell";
import ChatPage from "./pages/ChatPage";
import ListeningPage from "./pages/ListeningPage";
import NotFoundPage from "./pages/NotFoundPage";
import SettingsPage from "./pages/SettingsPage";
import WordsPage from "./pages/WordsPage";

export default function App() {
  return (
    <ThemeProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/words" replace />} />
          <Route path="/words" element={<WordsPage />} />
          <Route path="/listening" element={<ListeningPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ThemeProvider>
  );
}
