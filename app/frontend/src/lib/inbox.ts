/** S5 生词本（蓝图 §九.2）：统一加入/去重 + 来源文本规范。
 *
 * 来源规范：
 * - 听力/听写：`听力 · <素材标题> · 第N句` / `听写 · <素材标题> · 第N句`
 * - 对话：`对话 · <场景名>`
 * - 翻译练习：`翻译练习 · <错误类型>`
 * - 词卡详情（手动）：`词卡详情`
 * 重复加入：保留首次来源与时间（不覆盖），返回 existed 供页面提示「已在生词本」。
 */
import { db } from "./db";

export interface InboxAddResult {
  added: boolean;
  existed: boolean;
}

export async function addToInbox(word: string, source: string): Promise<InboxAddResult> {
  const key = word.trim().toLowerCase();
  if (!key) return { added: false, existed: false };
  const row = await db.inbox.get(key);
  if (row) return { added: false, existed: true };
  await db.inbox.put({ word: key, source: source.trim() || "词卡详情", createdAt: new Date().toISOString() });
  return { added: true, existed: false };
}

/** 听力/听写点词来源（蓝图 §九.2：素材标题+句子号） */
export function listeningSource(prefix: "听力" | "听写", title: string, lineIndex?: number): string {
  const base = `${prefix} · ${title.trim() || "素材"}`;
  return typeof lineIndex === "number" && lineIndex >= 0 ? `${base} · 第${lineIndex + 1}句` : base;
}

/** 对话纠错来源 */
export function chatSource(sceneName: string): string {
  return `对话 · ${(sceneName || "场景").trim()}`;
}

/** 翻译练习批改来源 */
export function translateSource(type?: string): string {
  const t = (type || "").trim();
  return t ? `翻译练习 · ${t}` : "翻译练习";
}
