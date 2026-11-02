import { NavLink } from "react-router-dom";
import { BookOpen, Headphones, MessageCircle, Settings } from "lucide-react";

const NAV_ITEMS = [
  { to: "/words", label: "单词", icon: BookOpen },
  { to: "/listening", label: "听力", icon: Headphones },
  { to: "/chat", label: "对话", icon: MessageCircle },
  { to: "/settings", label: "设置", icon: Settings },
] as const;

/** 桌面左侧栏（≥768px，蓝图 §2.1：200px，当前项高亮主色竖条） */
export default function Sidebar() {
  return (
    <aside className="hidden w-[200px] shrink-0 border-r border-border bg-surface md:block">
      <nav className="flex flex-col gap-1 p-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `relative flex items-center gap-2.5 rounded-btn px-3 py-2 text-sm ${
                isActive
                  ? "bg-primary/10 font-medium text-primary"
                  : "text-muted hover:bg-bg hover:text-text"
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute left-0 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-primary" />
                )}
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
