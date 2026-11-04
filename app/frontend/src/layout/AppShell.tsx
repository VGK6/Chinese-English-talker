import { Outlet, useLocation } from "react-router-dom";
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
  const showGlobalBar = !isMobile && pathname.startsWith("/listening");

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className={`min-w-0 flex-1 overflow-y-auto ${isMobile ? "pb-16" : ""}`}>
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
