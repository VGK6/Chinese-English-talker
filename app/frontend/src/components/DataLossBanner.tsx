import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { detectLearningDataLoss, formatMarkerTime, type DataLossReport } from "../lib/data-guard";

const DISMISS_KEY = "cet-loss-banner-dismissed";

function isDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/** 学习数据丢失告警横幅（S2.5b · T04b-03）：仅在本会话检测到缺失时出现，可关闭 */
export default function DataLossBanner() {
  const [report, setReport] = useState<DataLossReport | null>(null);
  const [hidden, setHidden] = useState(isDismissed);

  useEffect(() => {
    let alive = true;
    void detectLearningDataLoss().then((r) => {
      if (alive) setReport(r);
    });
    return () => {
      alive = false;
    };
  }, []);

  const dismiss = () => {
    setHidden(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // 忽略：仅影响本次会话隐藏
    }
  };

  if (!report?.lost || hidden) return null;

  return (
    <div
      role="alert"
      className="mb-4 flex flex-col gap-2 rounded-card border border-danger/40 bg-danger/10 p-3 text-sm sm:flex-row sm:items-center"
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-danger">检测到学习数据缺失（可能被浏览器清理或存储被替换）</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          {report.markers.lastStudy ? `上次学习：${formatMarkerTime(report.markers.lastStudy)} · ` : ""}
          如曾导出 learning-export.json，可在 设置 → 数据 → 导入复习数据 中恢复。
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Link to="/settings" className="rounded-btn bg-danger px-3 py-1.5 text-xs text-white hover:opacity-90">
          去恢复
        </Link>
        <button type="button" onClick={dismiss} className="rounded-btn border border-border px-3 py-1.5 text-xs text-muted hover:bg-bg hover:text-text">
          关闭
        </button>
      </div>
    </div>
  );
}
