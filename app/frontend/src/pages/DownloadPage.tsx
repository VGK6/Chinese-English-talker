import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import DownloadView from "../components/listening/DownloadView";

/** 下载页（蓝图 §5.5） */
export default function DownloadPage() {
  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl">下载页</h1>
      </header>
      <DownloadView />
    </section>
  );
}
