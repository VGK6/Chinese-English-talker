import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { History, Languages, MessageCircle, Target } from "lucide-react";
import { db } from "../lib/db";
import { useIsMobile } from "../hooks/useIsMobile";
import { SCENES, type ChatScene } from "../lib/scenes";
import { getResources, listConversations, type ConversationInfo } from "../lib/chat-api";
import Modal from "../components/Modal";
import { toast } from "../components/Toast";

const DIFFICULTY_LABEL: Record<ChatScene["difficulty"], string> = {
  cet4: "四级",
  cet6: "六级",
  ky: "考研",
  all: "综合",
};

const TARGETS_KEY = "chat-targets";

/** 对话场景选择页（S3 · 蓝图 §6.1）：6 场景 + 翻译练习 + 最近会话 */
export default function ChatPage() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const cards = useLiveQuery(() => db.cards.toArray(), []);
  const [deckOpen, setDeckOpen] = useState(false);
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [recent, setRecent] = useState<ConversationInfo[]>([]);

  const learnedByDeck = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of cards ?? []) if (c.reps > 0) map[c.deck] = (map[c.deck] ?? 0) + 1;
    return map;
  }, [cards]);

  useMemo(() => {
    void getResources()
      .then((v) => setLlmConfigured(v.llm_configured))
      .catch(() => setLlmConfigured(null));
    void listConversations(undefined)
      .then((list) => setRecent(list.slice(0, 6)))
      .catch(() => setRecent([]));
  }, []);

  const startScene = useCallback(
    (scene: ChatScene) => {
      if (scene.id === "review") {
        setDeckOpen(true);
        return;
      }
      navigate(`/chat/${scene.id}`);
    },
    [navigate]
  );

  const startReview = useCallback(
    async (deckId: string) => {
      const learned = (cards ?? []).filter((c) => c.deck === deckId && c.reps > 0).map((c) => c.word);
      if (learned.length < 3) {
        toast("该词书已学词不足，先背一些再练");
        return;
      }
      for (let i = learned.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [learned[i], learned[j]] = [learned[j], learned[i]];
      }
      const words = learned.slice(0, Math.min(10, learned.length));
      try {
        sessionStorage.setItem(TARGETS_KEY, JSON.stringify({ deck: deckId, words }));
      } catch {
        /* noop */
      }
      setDeckOpen(false);
      navigate("/chat/review");
    },
    [cards, navigate]
  );

  if (isMobile) {
    return (
      <section className="flex min-h-[50vh] flex-col items-center justify-center gap-3 rounded-card border border-border bg-surface p-8 text-center">
        <MessageCircle className="h-10 w-10 text-muted" aria-hidden />
        <h1 className="text-lg font-semibold">对话仅 PC 端可用</h1>
        <p className="max-w-sm text-sm text-muted">请在宽度 ≥768px 的电脑浏览器中访问对话模块。</p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">对话</h1>
          <p className="mt-1 text-sm text-muted">场景式双语对话 · 翻译练习 · 单词复习（语音对话后续阶段）</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/chat/translate")}
          className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
        >
          <Languages className="h-4 w-4" /> 翻译练习
        </button>
      </header>

      {llmConfigured === false && (
        <div className="rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          未配置模型：请前往 <button type="button" className="underline" onClick={() => navigate("/settings")}>设置→模型</button> 选择云端 API / llama.cpp / Ollama 后保存，对话功能才可用。
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SCENES.map((scene) => (
          <button
            key={scene.id}
            type="button"
            onClick={() => startScene(scene)}
            className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4 text-left transition-colors hover:border-primary/50"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">{scene.name}</h2>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">{DIFFICULTY_LABEL[scene.difficulty]}</span>
            </div>
            <p className="text-xs text-muted">{scene.desc}</p>
            <p className="text-xs leading-relaxed text-muted/80">{scene.target}</p>
            {scene.id === "review" && (
              <span className="mt-auto flex items-center gap-1 text-[11px] text-primary">
                <Target className="h-3.5 w-3.5" /> 需选择词书：已学 {Object.values(learnedByDeck).reduce((a, b) => a + b, 0)} 词
              </span>
            )}
          </button>
        ))}
      </div>

      {recent.length > 0 && (
        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <History className="h-4 w-4" /> 最近会话
          </h2>
          <ul className="mt-2 divide-y divide-border text-xs">
            {recent.map((conv) => (
              <li key={conv.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/chat/${conv.scene}?conversation=${conv.id}`)}
                  className="flex w-full items-center justify-between gap-2 py-1.5 text-left text-muted hover:text-text"
                >
                  <span className="truncate">{conv.title || "（未命名会话）"}</span>
                  <span className="shrink-0 text-[10px] text-muted/70">{conv.updated_at.slice(0, 16).replace("T", " ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={deckOpen} onClose={() => setDeckOpen(false)} title="选择复习词书">
        <p className="text-xs text-muted">从该词书的已学词（有复习记录）中抽取最多 10 个作为本轮目标词。</p>
        <div className="mt-3 space-y-2">
          {(decks ?? []).map((deck) => {
            const count = learnedByDeck[deck.id] ?? 0;
            return (
              <button
                key={deck.id}
                type="button"
                disabled={count < 3}
                onClick={() => void startReview(deck.id)}
                className="flex w-full items-center justify-between rounded-btn border border-border px-3 py-2 text-sm text-text hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>{deck.name}</span>
                <span className="text-xs text-muted">已学 {count} 词{count < 3 ? "（不足 3 词）" : ""}</span>
              </button>
            );
          })}
          {(decks ?? []).length === 0 && <p className="text-xs text-muted">词书加载中…</p>}
        </div>
      </Modal>
    </section>
  );
}
