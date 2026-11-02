import type { ReactNode } from "react";

interface PlaceholderPageProps {
  title: string;
  subtitle?: string;
  note?: string;
  children?: ReactNode;
}

/** 占位页通用骨架（计划 T0.2：骨架 + "开发中"徽标 + 说明） */
export default function PlaceholderPage({ title, subtitle, note, children }: PlaceholderPageProps) {
  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold md:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-primary">
          开发中
        </span>
      </header>
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((index) => (
          <div
            key={index}
            className="flex h-28 flex-col justify-between rounded-card border border-border bg-surface p-4"
          >
            <div className="space-y-2">
              <div className="h-2.5 w-24 rounded bg-border" />
              <div className="h-2 w-40 rounded bg-border/70" />
            </div>
            <div className="h-2.5 w-16 rounded bg-border" />
          </div>
        ))}
      </div>
      <p className="text-sm text-muted">
        {note ?? "本模块由后续实施阶段实现，当前为 S0 平台底座占位。"}
      </p>
    </section>
  );
}
