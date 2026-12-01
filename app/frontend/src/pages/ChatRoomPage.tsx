import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, MessageCircle, Mic, RefreshCw, Send, Square, Volume2, X } from "lucide-react";
import { db } from "../lib/db";
import { sceneById } from "../lib/scenes";
import {
  correctChat,
  getConversation,
  getResources,
  getTtsSettings,
  listConversations,
  streamChat,
  synthesizeSpeech,
  transcribeAudio,
  type ConversationInfo,
  type CorrectionItem,
  type RagHit,
  type TtsSettings,
} from "../lib/chat-api";
import {
  cancelRecording,
  msToClock,
  playSpeech,
  recordingElapsedMs,
  startRecording,
  stopRecording,
  stopSpeech,
} from "../lib/voice";
import { getCachedTranslation, messageCacheKey, setCachedTranslation } from "../lib/translate-cache";
import { addToInbox, chatSource } from "../lib/inbox";
import WordCardDrawer from "../components/WordCardDrawer";
import CorrectionCard from "../components/chat/CorrectionCard";
import { toast } from "../components/Toast";

interface UiMessage {
  id?: number;
  role: "user" | "assistant";
  textEn: string;
  createdAt: string;
}

const TARGETS_KEY = "chat-targets";

function highlightTargets(text: string, targets: string[]): { text: string; matched: string[] } {
  const matched: string[] = [];
  if (targets.length === 0) return { text, matched };
  const pattern = new RegExp(`\\b(${targets.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
  const out = text.replace(pattern, (m) => {
    matched.push(m.toLowerCase());
    return `\u0001${m}\u0002`;
  });
  return { text: out, matched };
}

/** 渲染目标词高亮（\u0001..\u0002 包裹） */
function RichText({ text, targets, className }: { text: string; targets: string[]; className?: string }) {
  if (targets.length === 0) return <span className={className}>{text}</span>;
  const { text: marked } = highlightTargets(text, targets);
  const parts = marked.split(/[\u0001\u0002]/);
  return (
    <span className={className}>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className="rounded bg-primary/20 px-0.5 text-primary">
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </span>
  );
}

/** 对话页（S3 · 蓝图 §6.2）：SSE 流式、双语、纠错、翻译、目标词高亮、历史会话 */
export default function ChatRoomPage() {
  const { scene: sceneId = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const scene = sceneById(sceneId);

  const [conversationId, setConversationId] = useState<string | null>(search.get("conversation"));
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [streaming, setStreaming] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [refs, setRefs] = useState<RagHit[]>([]);
  const [corrections, setCorrections] = useState<Record<number, CorrectionItem[]>>({});
  const [correctionOpen, setCorrectionOpen] = useState<Record<number, boolean>>({});
  const [zhVisible, setZhVisible] = useState<Record<number, string>>({});
  const [history, setHistory] = useState<ConversationInfo[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wordDrawer, setWordDrawer] = useState<string | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [allTargets, setAllTargets] = useState<string[]>([]);
  const [targetsDeck, setTargetsDeck] = useState<string>("");
  // S4 语音状态
  const [recording, setRecording] = useState(false);
  const [recMs, setRecMs] = useState(0);
  const [recBusy, setRecBusy] = useState(false);
  const [asrReady, setAsrReady] = useState<boolean | null>(null);
  const [ttsReady, setTtsReady] = useState<boolean | null>(null);
  const [ttsSettings, setTtsSettings] = useState<TtsSettings>({ voice: "", rate: 1 });
  const [voiceReply, setVoiceReply] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const usage = useMemo(() => {
    if (targets.length === 0) return 0;
    const haystack = [streaming, ...messages.map((m) => m.textEn)].join(" ").toLowerCase();
    return targets.filter((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(haystack)).length;
  }, [targets, messages, streaming]);

  useEffect(() => {
    void (async () => {
      try {
        const view = await getResources();
        setLlmConfigured(view.llm_configured);
        setAsrReady(view.asr_ready);
        setTtsReady(view.tts_ready);
      } catch {
        setLlmConfigured(null);
        setAsrReady(false);
        setTtsReady(false);
      }
    })();
    void (async () => {
      try {
        const tts = await getTtsSettings();
        setTtsSettings({ voice: tts.voice, rate: tts.rate });
      } catch {
        /* 语音设置读取失败：使用默认音色 */
      }
    })();
    try {
      setVoiceReply(localStorage.getItem("chatVoiceReply") === "1");
    } catch {
      /* noop */
    }
  }, []);

  // 录音计时（S4）
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecMs(recordingElapsedMs()), 200);
    return () => window.clearInterval(timer);
  }, [recording]);

  // S4-02：在线/离线状态实时监听（断网时 🎤 立即置灰，无需重渲染）
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // 场景进入：读取目标词（单词复习场景）
  useEffect(() => {
    if (scene?.id !== "review") return;
    try {
      const raw = sessionStorage.getItem(TARGETS_KEY);
      if (raw) {
        const data = JSON.parse(raw) as { deck: string; words: string[] };
        setTargets(data.words ?? []);
        setTargetsDeck(data.deck ?? "");
        void (async () => {
          const cards = await db.cards.toArray();
          const learned = cards.filter((c) => c.deck === (data.deck ?? "") && c.reps > 0).map((c) => c.word);
          setAllTargets(learned);
        })();
      }
    } catch {
      /* noop */
    }
  }, [scene?.id]);

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight });
  }, [messages.length, streaming]);

  const loadConversation = useCallback(async (id: string) => {
    try {
      const data = await getConversation(id);
      setConversationId(id);
      setMessages(
        data.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({ id: m.id, role: m.role, textEn: m.text_en, createdAt: m.created_at }))
      );
      setHistoryOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (conversationId) void loadConversation(conversationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openHistory = async () => {
    try {
      const list = await listConversations(scene?.id);
      setHistory(list);
      setHistoryOpen(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const runCorrection = async (index: number, text: string) => {
    try {
      const items = await correctChat(text);
      if (items.length > 0) {
        setCorrections((prev) => ({ ...prev, [index]: items }));
        setCorrectionOpen((prev) => ({ ...prev, [index]: false }));
      }
    } catch {
      /* 纠错失败静默 */
    }
  };

  /** S5：对话纠错 → 生词本（来源=场景名；重复加入保留首次） */
  const addCorrectionToInbox = async (word: string) => {
    const result = await addToInbox(word, chatSource(scene?.name ?? "场景"));
    toast(result.existed ? "已在生词本" : "已加入生词本");
  };

  const send = async () => {
    if (!scene || busy) return;
    const text = input.trim();
    if (!text) return;
    setError(null);
    setBusy(true);
    setInput("");
    stopSpeech();
    setSpeakingIndex(null);
    const userMsg: UiMessage = { role: "user", textEn: text, createdAt: new Date().toISOString() };
    const nextMessages = [...messages, userMsg];
    const assistantIndex = nextMessages.length;
    setMessages(nextMessages);
    setStreaming("");
    setRefs([]);
    const controller = new AbortController();
    abortRef.current = controller;
    let full = "";
    try {
      await streamChat(
        {
          messages: nextMessages.map((m) => ({ role: m.role, content: m.textEn })),
          system_prompt: scene.systemPrompt,
          scene: scene.id,
          targets: scene.id === "review" ? targets : undefined,
          conversation_id: conversationId,
        },
        controller.signal,
        {
          onMeta: (cid) => setConversationId(cid || null),
          onRefs: (hits) => setRefs(hits),
          onDelta: (delta) => {
            full += delta;
            setStreaming(full);
          },
          onError: (msg) => setError(msg),
          onDone: (done) => {
            setStreaming("");
            const finalText = done || full;
            if (!finalText) return;
            setMessages((prev) => [...prev, { role: "assistant", textEn: finalText, createdAt: new Date().toISOString() }]);
            void runCorrection(assistantIndex, finalText);
            if (voiceReply) void speakMessage(assistantIndex, finalText);
          },
        }
      );
    } catch (err) {
      setStreaming("");
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setStreaming("");
  };

  /** S4：播放某条助手消息（edge-tts 合成；再次点击/发送新消息打断） */
  const speakMessage = async (index: number, text: string) => {
    if (!ttsReady) {
      toast("语音合成不可用（需联网，检查 设置→对话）");
      return;
    }
    if (speakingIndex === index) {
      stopSpeech();
      setSpeakingIndex(null);
      return;
    }
    stopSpeech();
    setSpeakingIndex(index);
    try {
      const blob = await synthesizeSpeech(text, ttsSettings.voice, ttsSettings.rate);
      await playSpeech(blob);
    } catch (err) {
      toast(err instanceof Error ? err.message : "语音合成失败（需联网）");
    } finally {
      setSpeakingIndex((cur) => (cur === index ? null : cur));
    }
  };

  /** S4：点击 🎤 开始/结束录音 → ASR → 回填输入框（可编辑，不自动发送） */
  const toggleRecord = async () => {
    if (recBusy) return;
    if (recording) {
      setRecBusy(true);
      const blob = await stopRecording();
      setRecording(false);
      if (!blob) {
        setRecBusy(false);
        toast("录音太短，请重试");
        return;
      }
      try {
        const text = await transcribeAudio(blob);
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
      } catch (err) {
        toast(err instanceof Error ? err.message : "语音识别失败，请重试");
      } finally {
        setRecBusy(false);
      }
      return;
    }
    const result = await startRecording();
    if (result.ok) {
      setRecording(true);
      setRecMs(0);
    } else {
      toast(result.error);
    }
  };

  const cancelRecord = () => {
    cancelRecording();
    setRecording(false);
    setRecMs(0);
  };

  const toggleVoiceReply = () => {
    setVoiceReply((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("chatVoiceReply", next ? "1" : "0");
      } catch {
        /* noop */
      }
      return next;
    });
  };

  const micDisabled = !online || asrReady === false;
  const voiceHint = !online
    ? "离线：语音输入不可用（文字对话不受影响）"
    : asrReady === false
      ? "语音识别不可用：请在 设置→模型 配置 ASR 模型目录"
      : "点击开始录音，再点结束并转写";

  const translateMessage = async (index: number, msg: UiMessage) => {
    if (zhVisible[index]) {
      setZhVisible((prev) => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
      return;
    }
    const cacheKey = messageCacheKey(msg.id, msg.textEn);
    const cached = getCachedTranslation(cacheKey);
    if (cached) {
      setZhVisible((prev) => ({ ...prev, [index]: cached }));
      return;
    }
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: [msg.textEn] }),
      });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const body = (await res.json()) as { detail?: string };
          if (body.detail) detail = body.detail;
        } catch {
          /* noop */
        }
        throw new Error(detail);
      }
      const data = (await res.json()) as { translations: string[] };
      const zh = data.translations?.[0] ?? "";
      setCachedTranslation(cacheKey, zh);
      setZhVisible((prev) => ({ ...prev, [index]: zh }));
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const shuffleTargets = async () => {
    if (!scene || scene.id !== "review" || allTargets.length === 0) return;
    const pool = [...allTargets];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const next = pool.slice(0, Math.min(10, pool.length));
    setTargets(next);
    try {
      sessionStorage.setItem(TARGETS_KEY, JSON.stringify({ deck: targetsDeck, words: next }));
    } catch {
      /* noop */
    }
  };

  if (!scene) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-muted">
        <p>场景不存在</p>
        <Link to="/chat" className="text-primary hover:underline">
          返回场景列表
        </Link>
      </div>
    );
  }

  return (
    <section className="flex h-[calc(100dvh-7rem)] flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <Link to="/chat" aria-label="返回场景" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold md:text-lg">{scene.name}</h1>
          <p className="truncate text-xs text-muted">{scene.desc}</p>
        </div>
        <button
          type="button"
          onClick={() => void openHistory()}
          className="rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text"
        >
          历史会话 ▾
        </button>
        <Link to="/chat/translate" className="rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text">
          翻译练习
        </Link>
      </header>

      {llmConfigured === false && (
        <div className="rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          未配置模型：<Link to="/settings" className="underline">前往 设置→模型</Link> 选择云端 API / llama.cpp / Ollama 并保存。
        </div>
      )}
      {error && (
        <div className="rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</div>
      )}
      {refs.length > 0 && (
        <div className="rounded-btn border border-border bg-surface px-3 py-2 text-[11px] text-muted">
          引用素材：{refs.map((r) => `「${r.text.slice(0, 40)}${r.text.length > 40 ? "…" : ""}」（${r.source}）`).join("；")}
        </div>
      )}

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto rounded-card border border-border bg-bg p-3">
        {messages.length === 0 && !streaming && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted">
            <MessageCircle className="h-8 w-8" />
            <p>开始对话：用英文发送第一句（回车发送）</p>
            <p className="text-xs">{scene.tips.join(" · ")}</p>
          </div>
        )}
        {messages.map((msg, index) => (
          <div key={index} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-card border px-3 py-2 text-sm leading-relaxed ${
                msg.role === "user" ? "border-primary/30 bg-primary/10" : "border-border bg-surface"
              }`}
            >
              <RichText text={msg.textEn} targets={msg.role === "assistant" ? targets : []} />
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                {msg.role === "assistant" && (
                  <>
                    <button type="button" onClick={() => void translateMessage(index, msg)} className="hover:text-primary">
                      显示中文{zhVisible[index] ? " ▴" : ""}
                    </button>
                    <button type="button" onClick={() => void translateMessage(index, msg)} className="hover:text-primary">
                      翻译此句
                    </button>
                    {corrections[index] && corrections[index].length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCorrectionOpen((prev) => ({ ...prev, [index]: !prev[index] }))}
                        className="text-amber-600 hover:text-amber-700"
                      >
                        ★ 纠错
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void speakMessage(index, msg.textEn)}
                      disabled={ttsReady === false}
                      title={ttsReady === false ? "语音合成不可用（需联网）" : "语音播报（播放中可再点停止）"}
                      className={`inline-flex items-center gap-0.5 ${speakingIndex === index ? "text-primary" : "hover:text-primary"} disabled:opacity-50`}
                    >
                      {speakingIndex === index ? (
                        <>
                          <Square className="h-3 w-3" /> 停止
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" /> 语音
                        </>
                      )}
                    </button>
                  </>
                )}
                <span className="text-[10px] text-muted/70">{new Date(msg.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
              {zhVisible[index] && <div className="mt-2 border-t border-border pt-1.5 text-xs text-muted">中文：{zhVisible[index]}</div>}
              {msg.role === "assistant" && corrections[index] && (
                <CorrectionCard
                  items={corrections[index]}
                  open={Boolean(correctionOpen[index])}
                  onToggle={() => setCorrectionOpen((prev) => ({ ...prev, [index]: !prev[index] }))}
                  onWord={(w) => setWordDrawer(w)}
                  onInbox={(w) => void addCorrectionToInbox(w)}
                />
              )}
            </div>
          </div>
        ))}
        {streaming && (
          <div className="flex justify-start">
            <div className="max-w-[85%] whitespace-pre-wrap rounded-card border border-border bg-surface px-3 py-2 text-sm leading-relaxed">
              <RichText text={streaming} targets={targets} />
              <span className="ml-1 inline-block h-4 w-0.5 animate-pulse bg-primary align-middle" />
            </div>
          </div>
        )}
      </div>

      {scene.id === "review" && targets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-btn border border-border bg-surface px-3 py-1.5 text-xs text-muted">
          <span>
            本轮用到 <span className="font-medium text-primary">{usage}</span>/{targets.length} 个目标词
          </span>
          <button type="button" onClick={() => void shuffleTargets()} className="flex items-center gap-1 hover:text-primary">
            <RefreshCw className="h-3.5 w-3.5" /> 换一批
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs text-muted">
          {recording ? (
            <span className="flex items-center gap-1.5 rounded-btn border border-danger/40 bg-danger/10 px-2 py-1 text-danger">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-danger" />
              录音中 <span className="font-mono tabular-nums">{msToClock(recMs)}</span>
              <button
                type="button"
                onClick={cancelRecord}
                className="ml-1 inline-flex items-center gap-0.5 rounded-btn border border-danger/40 px-2 py-0.5 hover:bg-danger/10"
              >
                <X className="h-3 w-3" /> 取消
              </button>
            </span>
          ) : (
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={voiceReply} onChange={toggleVoiceReply} className="h-3.5 w-3.5 accent-primary" />
              语音回复（自动播报）
            </label>
          )}
          {!online && <span className="text-[11px] text-amber-600">离线：语音输入不可用，文字对话不受影响</span>}
        </div>
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => void toggleRecord()}
            disabled={micDisabled || recBusy}
            title={voiceHint}
            className={`flex h-[44px] w-11 shrink-0 items-center justify-center rounded-card border transition-colors ${
              recording
                ? "border-danger bg-danger/10 text-danger"
                : "border-border bg-surface text-muted hover:text-text disabled:opacity-50"
            }`}
          >
            {recBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
          </button>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={2}
            placeholder={recBusy ? "识别中…" : "输入英文，回车发送（Shift+回车换行）"}
            className="min-h-[44px] flex-1 resize-none rounded-card border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {busy ? (
            <button type="button" onClick={stop} className="flex items-center gap-1 rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              <Square className="h-4 w-4" /> 停止
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!input.trim()}
              className="flex items-center gap-1 rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50"
            >
              <Send className="h-4 w-4" /> 发送
            </button>
          )}
        </div>
      </div>

      {historyOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setHistoryOpen(false)}>
          <aside className="h-full w-80 overflow-y-auto bg-surface p-4" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-medium">历史会话（{scene.name}）</h2>
            {history.length === 0 && <p className="mt-3 text-xs text-muted">暂无历史会话</p>}
            <ul className="mt-3 space-y-1">
              {history.map((conv) => (
                <li key={conv.id}>
                  <button
                    type="button"
                    onClick={() => void loadConversation(conv.id)}
                    className="w-full truncate rounded-btn px-2 py-1.5 text-left text-xs text-muted hover:bg-bg hover:text-text"
                  >
                    {conv.title || "（未命名会话）"}
                    <span className="ml-1 text-[10px] text-muted/70">{conv.updated_at.slice(0, 16).replace("T", " ")}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(false);
                navigate(`/chat/${scene.id}`);
                setConversationId(null);
                setMessages([]);
                setCorrections({});
                setZhVisible({});
              }}
              className="mt-4 w-full rounded-btn border border-border px-3 py-1.5 text-xs text-muted hover:text-text"
            >
              开新会话
            </button>
          </aside>
        </div>
      )}

      <WordCardDrawer
        open={Boolean(wordDrawer)}
        cardKey={null}
        word={wordDrawer}
        source={chatSource(scene.name)}
        onClose={() => setWordDrawer(null)}
      />
    </section>
  );
}
