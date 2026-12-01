import { NavLink } from "react-router-dom";
import { BookOpen, Headphones, Settings } from "lucide-react";

const TAB_ITEMS = [
  { to: "/words", label: "单词", icon: BookOpen },
  { to: "/listening", label: "听力", icon: Headphones },
  { to: "/settings", label: "设置", icon: Settings },
] as const;

/** 手机底部 TabBar（<768px，蓝图 §2.1：三项；对话入口不出现；S6 适配安全区） */
export default function BottomTabBar() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      {TAB_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${
              isActive ? "font-medium text-primary" : "text-muted"
            }`
          }
        >
          <Icon className="h-5 w-5" aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
