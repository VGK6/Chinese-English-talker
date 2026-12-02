import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import DownloadView from "../components/listening/DownloadView";
import LocalSearchPanel from "../components/listening/LocalSearchPanel";
import { useIsMobile } from "../hooks/useIsMobile";
import { isNativeApp } from "../lib/native";
import { REMOTE_SOURCE_HINT } from "../lib/search-remote";

/** 下载页（蓝图 §5.5 PC / §5.6 手机：S6.5 手机端独立联网搜索/下载，产物存手机本地） */
export default function DownloadPage() {
  const isMobile = useIsMobile();
  // S6.5：手机（原生 App 或窄屏浏览器）走「直连公网 → 存手机本地」，PC 保持原下载页（经 PC 后端）
  const localMode = isNativeApp() || isMobile;
  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl">{localMode ? "下载素材" : "下载页"}</h1>
      </header>
      {localMode ? (
        <>
          <p className="text-xs text-muted">
            {REMOTE_SOURCE_HINT}。下载完成后到「听力 → 本地素材」精听；导入字幕（.srt/.json）后可离线听写。
          </p>
          <LocalSearchPanel />
        </>
      ) : (
        <DownloadView />
      )}
    </section>
  );
}
