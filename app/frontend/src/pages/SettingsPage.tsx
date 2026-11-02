import { useTheme, type ThemeMode } from "../hooks/useTheme";
import PlaceholderPage from "./PlaceholderPage";

const MODE_LABELS: Record<ThemeMode, string> = {
  system: "跟随系统",
  light: "亮色",
  dark: "暗色",
};

const MODE_ORDER: ThemeMode[] = ["system", "light", "dark"];

const PENDING_SECTIONS = ["学习", "听力", "对话", "数据", "关于"];

export default function SettingsPage() {
  const { mode, setMode } = useTheme();

  return (
    <PlaceholderPage
      title="设置"
      subtitle="外观 · 学习 · 听力 · 对话 · 数据 · 关于"
      note="设置页其余分区由 F03 等后续窗口实现；本阶段仅「外观」可用。"
    >
      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">外观</h2>
        <p className="mt-1 text-xs text-muted">
          主题：跟随系统 / 亮色 / 暗色，本机持久化；顶栏太阳/月亮按钮与之联动。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {MODE_ORDER.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setMode(item)}
              className={`rounded-btn border px-3 py-1.5 text-sm ${
                mode === item
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted hover:bg-bg hover:text-text"
              }`}
            >
              {MODE_LABELS[item]}
            </button>
          ))}
        </div>
      </section>
      <section className="grid gap-2 sm:grid-cols-2">
        {PENDING_SECTIONS.map((name) => (
          <div
            key={name}
            className="flex items-center justify-between rounded-card border border-border bg-surface px-4 py-3 text-sm text-muted"
          >
            <span>{name}</span>
            <span className="text-xs">开发中</span>
          </div>
        ))}
      </section>
    </PlaceholderPage>
  );
}
