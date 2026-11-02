/** 自定义词书 id：custom-<8位hex>（契约 Deck.id 规则） */
export function genCustomDeckId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return "custom-" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 本地日期字符串 YYYY-MM-DD（用于统计/到期判断，按本地时区） */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 当日结束时间（含今天） */
export function endOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function formatDue(due: string | undefined): string {
  if (!due) return "—";
  const d = new Date(due);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
