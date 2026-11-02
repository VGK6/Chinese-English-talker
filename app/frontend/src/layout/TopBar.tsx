import { Link } from "react-router-dom";
import { Activity, Moon, Settings, Sun } from "lucide-react";
import { useHealth } from "../hooks/useHealth";
import { useTheme } from "../hooks/useTheme";

const STATUS_META = {
  online: { dot: "bg-success", label: "后端已连接" },
  offline: { dot: "bg-danger", label: "后端未连接" },
  connecting: { dot: "bg-muted", label: "正在连接后端…" },
} as const;

export default function TopBar() {
  const { status, version } = useHealth();
  const { resolved, toggle } = useTheme();
  const meta = STATUS_META[status];

  return (
    <header className="flex h-12 items-center justify-between gap-2 border-b border-border bg-surface px-4 md:h-14 md:px-6">
      <Link
        to="/words"
        className="flex min-w-0 items-center gap-2 text-sm font-semibold text-primary md:text-base"
      >
        <Activity className="h-5 w-5 shrink-0" aria-hidden />
        <span className="truncate">Chinese-English Talker</span>
      </Link>
      <div className="flex items-center gap-1.5 md:gap-3">
        <span
          className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted"
          title={version ? `${meta.label}（v${version}）` : meta.label}
        >
          <span
            className={`inline-block h-2 w-2 rounded-full ${meta.dot} ${
              status === "connecting" ? "animate-pulse" : ""
            }`}
          />
          <span className="hidden sm:inline">{meta.label}</span>
        </span>
        <button
          type="button"
          onClick={toggle}
          aria-label={resolved === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
          title={resolved === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
          className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text"
        >
          {resolved === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
        <Link
          to="/settings"
          aria-label="设置"
          title="设置"
          className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text"
        >
          <Settings className="h-5 w-5" />
        </Link>
      </div>
    </header>
  );
}
