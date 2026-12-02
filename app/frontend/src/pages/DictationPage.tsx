import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bookmark, Lightbulb, Play, SkipForward, Upload } from "lucide-react";
import { api } from "../lib/listening-api";
import { resolveMaterial, type ResolvedMaterial } from "../lib/material-source";
import { db } from "../lib/db";
import { judgeSentence, type JudgeResult } from "../lib/dictation";
import { markLastStudy } from "../lib/data-guard";
import { isLocalId, setLocalTranscript } from "../lib/materials-local";
import { parseSubtitleFile } from "../lib/srt";
import { usePlayer } from "../hooks/usePlayer";
import DictationResult from "../components/listening/DictationResult";
import WordCardDrawer from "../components/WordCardDrawer";
import { toast } from "../components/Toast";
import { listeningSource } from "../lib/inbox";

/** 听写模式（蓝图 §5.3；S6.5 FIX-M2：进入/刷新即加载素材音频；FIX-M7：本地素材听写） */
export default function DictationPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const player = usePlayer();
  const [material, setMaterial] = useState<ResolvedMaterial | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [index, setIndex] = useState(0);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<JudgeResult | null>(null);
  const [answerShown, setAnswerShown] = useState(false);
  const [results, setResults] = useState<Record<number, { score: number; wrong: string[] }>>({});
  const [finished, setFinished] = useState(false);
  const [wordOpen, setWordOpen] = useState<string | null>(null);
  const [wordSource, setWordSource] = useState<string>("听写 · 素材");
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const subtitleRef = useRef<HTMLInputElement | null>(null);

  const isLocal = material?.local === true;
  const lines = material?.transcript?.lines ?? [];
  const current = lines[index] ?? null;

  const load = useCallback(async () => {
    try {
      const resolved = await resolveMaterial(id);
      setMaterial(resolved);
      if (resolved?.transcript) {
        const total = resolved.transcript.lines.length;
        const progress = await db.dictationProgress.get(id);
        if (progress && total > 0) {
          if (progress.totalLines !== total) {
            // T1.5-9d：同 id 素材被重导入/替换（句子数不符）→ 旧进度失效，重新开始
            await db.dictationProgress.delete(id);
          } else {
            if (progress.scores) setResults(progress.scores);
            const firstUndone = resolved.transcript.lines.findIndex((_, i) => !progress.doneLines.includes(i));
            if (firstUndone === -1) setFinished(true);
            else setIndex(firstUndone);
          }
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // S6.5（FIX-M2）：加载素材音频（直接进入/刷新也有声：playTrack 后由下方「进入句子」playSegment 发声）
  useEffect(() => {
    if (!material || !material.transcript) return;
    player.playTrack(
      { kind: "material", id: material.id, title: material.title, url: material.audioUrl, local: material.local },
      material.transcript.lines,
      false
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [material?.id, material?.audioUrl, material?.transcript?.lines.length]);

  // T1.5-9c：进行中刷新/关闭前提示（进度已随提交即时保存）
  useEffect(() => {
    if (loading || finished) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [loading, finished]);

  // 进入句子：尝试播放一遍并聚焦输入框
  useEffect(() => {
    if (!material || !current) return;
    player.playSegment(current.start_ms, current.end_ms);
    window.setTimeout(() => inputRef.current?.focus(), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, material?.id, material?.transcript?.lines.length]);

  const playLine = useCallback(() => {
    if (current) player.playSegment(current.start_ms, current.end_ms);
  }, [current, player]);

  /** S6.5（Q1）：本地素材导入字幕后即可听写（离线） */
  const importSubtitle = async (file: File | null | undefined) => {
    if (!file || !isLocal) return;
    try {
      const parsed = parseSubtitleFile(await file.text(), file.name);
      await setLocalTranscript(id, parsed);
      toast(`字幕已导入：${parsed.lines.length} 句`);
      setLoading(true);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      if (subtitleRef.current) subtitleRef.current.value = "";
    }
  };

  const submit = () => {
    if (!current) return;
    const judged = judgeSentence(current.text, input);
    setResult(judged);
    setAnswerShown(false);
    const entry = {
      score: judged.score,
      wrong: judged.words
        .filter((w) => w.kind !== "correct")
        .map((w) => (w.kind === "missing" ? w.expected : w.actual)),
    };
    setResults((prev) => ({ ...prev, [index]: entry }));
    void saveProgress(index, entry);
    inputRef.current?.blur();
  };

  const showAnswer = () => {
    if (!current) return;
    setAnswerShown(true);
    setResult(null);
    const entry = { score: 0, wrong: [] as string[] };
    setResults((prev) => ({ ...prev, [index]: entry }));
    void saveProgress(index, entry);
  };

  /** 立即保存进度 + 当次成绩（T1.5-9c：提交/显示答案即落库，返回/刷新不丢） */
  const saveProgress = async (lineIndex: number, entry?: { score: number; wrong: string[] }) => {
    const row = (await db.dictationProgress.get(id)) ?? {
      materialId: id,
      doneLines: [] as number[],
      totalLines: lines.length,
      updatedAt: "",
    };
    const done = new Set(row.doneLines);
    done.add(lineIndex);
    const scores = { ...(row.scores ?? {}) };
    if (entry) scores[lineIndex] = entry;
    const now = new Date();
    await db.dictationProgress.put({
      materialId: id,
      doneLines: [...done].sort((a, b) => a - b),
      totalLines: lines.length,
      scores,
      updatedAt: now.toISOString(),
    });
    markLastStudy(now);
  };

  const next = async () => {
    if (!current) return;
    await saveProgress(index);
    setInput("");
    setResult(null);
    setAnswerShown(false);
    const nextIndex = index + 1;
    if (nextIndex >= lines.length) setFinished(true);
    else setIndex(nextIndex);
  };

  const saveSentence = async () => {
    if (!material || !current) return;
    if (isLocal) {
      toast("片段库为 PC 端功能（本地素材暂不支持收藏片段）");
      return;
    }
    try {
      await api.cutMaterial({
        material_id: material.id,
        start_ms: current.start_ms,
        end_ms: current.end_ms,
        name: current.text.slice(0, 40),
      });
      toast("已收藏为片段");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const restart = async () => {
    await db.dictationProgress.delete(id);
    setResults({});
    setIndex(0);
    setInput("");
    setResult(null);
    setAnswerShown(false);
    setFinished(false);
  };

  const stats = (() => {
    const entries = Object.values(results);
    if (entries.length === 0) return { accuracy: 0, wrongTop: [] as { word: string; count: number }[] };
    const totalScore = entries.reduce((sum, item) => sum + item.score, 0);
    const accuracy = Math.round(totalScore / entries.length);
    const counts = new Map<string, number>();
    for (const entry of entries) {
      for (const word of entry.wrong) {
        if (!word) continue;
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
    const wrongTop = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([word, count]) => ({ word, count }));
    return { accuracy, wrongTop };
  })();

  if (loading) {
    return <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">加载素材…</div>;
  }
  if (!material) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2">
        <p className="text-sm text-danger">{loadError || (isLocalId(id) ? "本地素材不存在（可能已被删除）" : "素材不存在")}</p>
        <Link to="/listening" className="rounded-btn border border-border px-3 py-1.5 text-sm">返回素材库</Link>
      </div>
    );
  }
  if (!current) {
    // 本地素材无字幕：听写需要字幕（S6.5 Q1 方案 A）
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border p-8 text-center">
        <p className="text-sm text-muted">
          {isLocal ? "该素材无字幕，无法听写" : "该素材未转写，无法听写"}
        </p>
        <p className="text-xs text-muted">
          {isLocal ? "导入字幕（.srt/.json）后即可离线听写；也可先到精听页播放熟悉语音。" : "请先到精听页转写后再听写。"}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {isLocal && (
            <>
              <button
                type="button"
                onClick={() => subtitleRef.current?.click()}
                className="flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg"
              >
                <Upload className="h-4 w-4" /> 导入字幕
              </button>
              <input
                ref={subtitleRef}
                type="file"
                accept=".srt,.vtt,.json,text/plain,application/json"
                className="hidden"
                onChange={(event) => void importSubtitle(event.target.files?.[0])}
              />
            </>
          )}
          <Link to={`/listening/player/${id}`} className="rounded-btn border border-border px-3 py-1.5 text-sm">
            去精听页
          </Link>
          <Link to="/listening" className="rounded-btn border border-border px-3 py-1.5 text-sm">返回素材库</Link>
        </div>
      </div>
    );
  }

  if (finished) {
    return (
      <section className="flex flex-col gap-4">
        <header className="flex items-center gap-2">
          <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="truncate text-lg font-semibold">听写完成 · {material.title}</h1>
          <Link to={`/listening/player/${material.id}`} className="ml-auto shrink-0 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text">
            精听
          </Link>
        </header>
        <div className="rounded-card border border-border bg-surface p-5 text-center">
          <div className="text-4xl font-semibold text-primary">{stats.accuracy}</div>
          <div className="mt-1 text-xs text-muted">本次平均正确率（按已答句子计）</div>
        </div>
        <div className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-sm font-medium">错词 Top（点击加入词书）</h2>
          {stats.wrongTop.length === 0 ? (
            <p className="mt-2 text-xs text-muted">没有错词 🎉</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {stats.wrongTop.map((item) => (
                <button
                  key={item.word}
                  type="button"
                  onClick={() => {
                    setWordSource(listeningSource("听写", material.title));
                    setWordOpen(item.word);
                  }}
                  className="rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:border-primary/50 hover:text-primary"
                >
                  {item.word} ×{item.count}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void restart()} className="rounded-btn border border-border px-4 py-2 text-sm text-muted hover:bg-bg hover:text-text">
            重新开始
          </button>
          <button type="button" onClick={() => navigate("/listening")} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg">
            返回素材库
          </button>
        </div>
        <WordCardDrawer open={Boolean(wordOpen)} cardKey={null} word={wordOpen} source={wordSource} onClose={() => setWordOpen(null)} />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="truncate text-base font-semibold md:text-lg">听写模式 · {material.title}</h1>
          {isLocal && <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">本地</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">第 {index + 1}/{lines.length} 句</span>
          <Link to={`/listening/player/${material.id}`} className="shrink-0 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text">
            精听
          </Link>
        </div>
      </header>
      <div className="h-1 rounded-full bg-border">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(((index + 1) / lines.length) * 100)}%` }} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={playLine} className="flex items-center gap-1 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
          <Play className="h-4 w-4" /> 播放本句
        </button>
        <button type="button" onClick={playLine} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
          再听一次
        </button>
        {!isLocal && (
          <button type="button" onClick={() => void saveSentence()} className="flex items-center gap-1 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            <Bookmark className="h-4 w-4" /> 收藏此句
          </button>
        )}
      </div>

      <textarea
        ref={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (result || answerShown) void next();
            else submit();
          }
        }}
        rows={3}
        placeholder="听写这句英文，回车提交（Shift+回车换行）"
        className="w-full rounded-card border border-border bg-surface px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary"
      />

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={submit} disabled={!input.trim() || Boolean(result) || answerShown} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50">
          提交
        </button>
        <button type="button" onClick={showAnswer} disabled={answerShown} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text disabled:opacity-50">
          <Lightbulb className="h-4 w-4" /> 显示答案
        </button>
        <button type="button" onClick={() => void next()} disabled={!result && !answerShown} className="flex items-center gap-1 rounded-btn border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary disabled:opacity-50">
          <SkipForward className="h-4 w-4" /> 下一句
        </button>
      </div>

      {answerShown && current && (
        <div className="rounded-btn border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <span className="text-xs text-amber-600">答案（本句记 0 分）：</span>
          {current.text}
        </div>
      )}
      {result && <DictationResult result={result} />}

      <WordCardDrawer open={Boolean(wordOpen)} cardKey={null} word={wordOpen} source={wordSource} onClose={() => setWordOpen(null)} />
    </section>
  );
}
