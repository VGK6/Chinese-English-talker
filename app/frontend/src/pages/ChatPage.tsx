import { MessageCircle } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import PlaceholderPage from "./PlaceholderPage";

export default function ChatPage() {
  const isMobile = useIsMobile();

  // 蓝图 §2.1：手机端隐藏对话入口；直接访问 /chat 显示提示页
  if (isMobile) {
    return (
      <section className="flex min-h-[50vh] flex-col items-center justify-center gap-3 rounded-card border border-border bg-surface p-8 text-center">
        <MessageCircle className="h-10 w-10 text-muted" aria-hidden />
        <h1 className="text-lg font-semibold">对话仅 PC 端可用</h1>
        <p className="max-w-sm text-sm text-muted">
          请在宽度 ≥768px 的电脑浏览器中访问对话模块。
        </p>
      </section>
    );
  }

  return (
    <PlaceholderPage
      title="对话"
      subtitle="场景选择 · 文字对话 · 翻译练习（语音对话后续阶段）"
      note="对话模块（F03/F04）实现后将在此提供场景式双语对话与翻译练习。"
    />
  );
}
