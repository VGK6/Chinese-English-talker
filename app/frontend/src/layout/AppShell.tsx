import { useEffect } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useIsMobile } from "../hooks/useIsMobile";
import { Toaster } from "../components/Toast";
import DataLossBanner from "../components/DataLossBanner";
import BottomTabBar from "./BottomTabBar";
import GlobalControlBar from "./GlobalControlBar";
import Sidebar from "./Sidebar";
import TopBar from "./TopBar";

export default function AppShell() {
  const isMobile = useIsMobile();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const showGlobalBar = !isMobile && pathname.startsWith("/listening");

  // S6（蓝图 §8.1）：手机端不出现对话入口——直接访问 /chat 路由时回到单词页
  useEffect(() => {
    if (isMobile && pathname.startsWith("/chat")) navigate("/words", { replace: true });
  }, [isMobile, pathname, navigate]);

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className={`min-w-0 flex-1 overflow-y-auto ${isMobile ? "pb-[calc(4rem+env(safe-area-inset-bottom))]" : ""}`}>
          <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
            <DataLossBanner />
            <Outlet />
            {showGlobalBar && <GlobalControlBar />}
          </div>
        </main>
      </div>
      <BottomTabBar />
      <Toaster />
    </div>
  );
}
