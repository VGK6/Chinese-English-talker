/** S6.7（FIX-Q6）：对话页数据门面（store）。
 *
 * 单词复习场景需要「该词书已学词」作为对话目标词；页面不再直接 import db。
 */
import { db } from "./db";

/** 某词书中「已学过（reps > 0）」的单词列表（用于单词复习场景的目标词） */
export async function listLearnedWords(deckId: string): Promise<string[]> {
  const cards = await db.cards.where("deck").equals(deckId).toArray();
  return cards.filter((card) => card.reps > 0).map((card) => card.word);
}
