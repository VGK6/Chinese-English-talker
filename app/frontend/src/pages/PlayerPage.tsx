import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ClipboardCopy, Languages, ListMusic, Scissors, Zap } from "lucide-react";
import type { Transcript } from "@contracts";
import { api, type MaterialItem } from "../lib/listening-api";
import { useTranscribeTasks } from "../lib/transcribe-store";
import { usePlayer } from "../hooks/usePlayer";
import AudioPlayerPanel from "../components/listening/AudioPlayerPanel";
import TranscriptView from "../components/listening/TranscriptView";
import WordCardDrawer from "../components/WordCardDrawer";
import { toast } from "../components/Toast";
import { listeningSource } from "../lib/inbox";

/** 精听页（蓝图 §5.2） */
export default function PlayerPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const player = usePlayer();
  const { tasks, start: startTask } = useTranscribeTasks();
  const [material, setMaterial] = useState<MaterialItem | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showTranslation, setShowTranslation] = useState(true);
  const [wordOpen, setWordOpen] = useState<string | null>(null);
  const [wordSource, setWordSource] = useState<string>("听力 · 素材");
  const [selection, setSelection] = useState<{ text: string; startMs: number; endMs: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const materials = await api.listMaterials();
      const found = materials.find((m) => m.id === id) ?? null;
      setMaterial(found);
      if (found && found.transcript_path) {
        const t = await api.getTranscript(id);
        setTranscript(t);
        setShowTranslation(Boolean(found.translated));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // 装载播放器（不自动播放，避免浏览器自动播放限制）
  useEffect(() => {
    if (material && transcript) {
      player.playTrack(
        { kind: "material", id: material.id, title: material.title, url: api.materialAudioUrl(material.id) },
        transcript.lines,
        false
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [material?.id, transcript?.lines.length]);

  // FIX-04：全局转写任务状态（切页/刷新后仍可见；完成后自动加载字幕）
  const task = material ? tasks[material.id] : undefined;
  const transcribing = task?.status === "running";
  const transcribePercent = transcribing ? task?.progress ?? 0 : 0;

  useEffect(() => {
    if (!task || task.status === "running") return;
    if (task.status === "done") {
      toast("转写完成");
      void load();
    } else if (task.status === "error") {
      toast(`转写失败：${task.error ?? "未知错误"}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.status, task?.materialId]);

  const startTranscribe = async () => {
    if (!material || transcribing) return;
    try {
      await startTask(material.id);
      toast("转写中，请稍候…（可切换到其他页面，进度保留）");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const addClipFromLine = async (index: number) => {
    if (!material || !transcript) return;
    const line = transcript.lines[index];
    if (!line) return;
    try {
      await api.cutMaterial({
        material_id: material.id,
        start_ms: line.start_ms,
        end_ms: line.end_ms,
        name: line.text.slice(0, 40),
      });
      toast("已加入片段库");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  // 快捷键（PC）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === " ") {
        e.preventDefault();
        player.toggle();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        player.seek(player.timeMs - 3000);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        player.seek(player.timeMs + 3000);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        player.prevLine();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        player.nextLine();
      } else if (e.key === "Escape") {
        navigate("/listening");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player, navigate]);

  const saveSelection = async () => {
    if (!material || !selection) return;
    try {
      await api.cutMaterial({
        material_id: material.id,
        start_ms: selection.startMs,
        end_ms: selection.endMs,
        name: selection.text.slice(0, 40),
      });
      toast("已保存到片段库");
      setSelection(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const copySelection = async () => {
    if (!selection) return;
    try {
      await navigator.clipboard.writeText(selection.text);
      toast("已复制文本");
    } catch {
      toast("复制失败（浏览器权限）");
    }
  };

  const loopSelection = () => {
    if (!selection) return;
    player.setAB(selection.startMs, selection.endMs);
    player.setLoopMode("ab");
    player.seek(selection.startMs);
    toast("已设置区间循环");
  };

  if (loading) {
    return <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">加载素材…</div>;
  }
  if (!material) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2">
        <p className="text-sm text-danger">素材不存在</p>
        <Link to="/listening" className="rounded-btn border border-border px-3 py-1.5 text-sm">返回素材库</Link>
      </div>
    );
  }

  const hasTranslations = transcript?.lines.some((line) => line.translation) ?? false;

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="truncate text-base font-semibold md:text-lg">{material.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={`/listening/dictation/${material.id}`}
            className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text"
          >
            <ListMusic className="h-3.5 w-3.5" /> 听写模式
          </Link>
          <button
            type="button"
            onClick={() => setShowTranslation((prev) => !prev)}
            disabled={!hasTranslations}
            title={hasTranslations ? "显示/隐藏句级译文" : "暂无译文（可点素材卡的译文按钮生成）"}
            className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Languages className="h-3.5 w-3.5" /> {showTranslation ? "译文开" : "译文关"}
          </button>
        </div>
      </header>

      {error && <p className="text-sm text-danger">{error}</p>}

      {!transcript ? (
        <div className="flex min-h-[36vh] flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border p-8 text-center">
          <p className="text-sm text-muted">该素材尚未转写，请先转写后再精听</p>
          <button
            type="button"
            onClick={() => void startTranscribe()}
            disabled={transcribing}
            className="flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> {transcribing ? `转写中 ${Math.round(transcribePercent * 100)}%` : "开始转写"}
          </button>
          <p className="text-xs text-muted">转写使用本地 faster-whisper（CPU 兜底约 12 秒/分钟音频）</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="shrink-0 md:w-[360px]">
            <div className="space-y-3 rounded-card border border-border bg-surface p-4">
              <AudioPlayerPanel />
              {selection && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-btn bg-bg p-2 text-xs">
                  <span className="min-w-0 flex-1 truncate text-muted">已选：{selection.text}</span>
                  <button type="button" onClick={() => void saveSelection()} className="flex items-center gap-1 rounded-btn border border-border px-2 py-1 text-muted hover:text-text" title="保存片段">
                    <Scissors className="h-3.5 w-3.5" /> 保存片段
                  </button>
                  <button type="button" onClick={loopSelection} className="rounded-btn border border-border px-2 py-1 text-muted hover:text-text">
                    循环该句
                  </button>
                  <button type="button" onClick={() => void copySelection()} className="flex items-center gap-1 rounded-btn border border-border px-2 py-1 text-muted hover:text-text" title="复制纯文本">
                    <ClipboardCopy className="h-3.5 w-3.5" /> 复制
                  </button>
                </div>
              )}
            </div>
            <p className="mt-2 px-1 text-[11px] text-muted">快捷键：空格 播放/暂停 · ←/→ 快退进 3s · ↑/↓ 上下句 · Esc 返回</p>
          </div>
          <div className="flex min-h-[50vh] min-w-0 flex-1 flex-col rounded-card border border-border bg-surface p-2">
            <TranscriptView
              lines={transcript.lines}
              showTranslation={showTranslation}
              onWordClick={(word, lineIndex) => {
                setWordSource(listeningSource("听力", material?.title ?? "素材", lineIndex));
                setWordOpen(word);
              }}
              onSelectionChange={setSelection}
              onAddClip={(index) => void addClipFromLine(index)}
            />
          </div>
        </div>
      )}

      <WordCardDrawer
        open={Boolean(wordOpen)}
        cardKey={null}
        word={wordOpen}
        source={wordSource}
        onClose={() => setWordOpen(null)}
      />
    </section>
  );
}
