import { useEffect, useRef, useState } from "react";
import { useTheme, type ThemeMode } from "../hooks/useTheme";
import { useIsMobile } from "../hooks/useIsMobile";
import { db } from "../lib/db";
import { getSetting, getLearningSettings, saveLearningSettings, setSetting, type LearningSettings } from "../lib/settings";
import { applyImport, downloadExport, buildExportFile, exportFileName, hasSnapshot, previewImport, restoreSnapshot } from "../lib/export-import";
import type { ExportFile, MergePlan } from "../lib/merge";
import { clearAllLearning } from "../lib/decks";
import {
  formatMarkerTime,
  getMarkers,
  getPersistStatus,
  requestPersistentStorage,
  type PersistStatus,
} from "../lib/data-guard";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import ModelSettingsSection from "../components/ModelSettingsSection";
import { toast } from "../components/Toast";
import { fetchSecurityStatus, generateApiToken, getApiBase, getApiToken, joinApiUrl, setApiBase, setApiToken, type SecurityStatus } from "../lib/api-base";
import { getTtsSettings, listTtsVoices, saveTtsSettings, type TtsVoice } from "../lib/chat-api";
import { percentFromVoiceRate, voiceRateFromPercent } from "../lib/voice";

const MODE_LABELS: Record<ThemeMode, string> = {
  system: "跟随系统",
  light: "亮色",
  dark: "暗色",
};

const MODE_ORDER: ThemeMode[] = ["system", "light", "dark"];

/** 设置页：外观（S0）+ 学习 / 数据（S1）+ 对话 / 模型（S3）+ 语音 TTS（S4，蓝图 §七、§4.5、§7.2、§6.4） */
export default function SettingsPage() {
  const { mode, setMode } = useTheme();
  const isMobile = useIsMobile();
  const [learning, setLearning] = useState<LearningSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [newTarget, setNewTarget] = useState("");
  const [reviewLimit, setReviewLimit] = useState("");
  const [chatRounds, setChatRounds] = useState("10");
  const [chatRoundsDirty, setChatRoundsDirty] = useState(false);
  // S4 语音（TTS）
  const [ttsVoices, setTtsVoices] = useState<TtsVoice[]>([]);
  const [ttsVoice, setTtsVoice] = useState("en-US-AriaNeural");
  const [ttsRatePct, setTtsRatePct] = useState(0);
  const [ttsDirty, setTtsDirty] = useState(false);
  const [ttsSaving, setTtsSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importData, setImportData] = useState<{ file: ExportFile; plan: MergePlan; fileName: string } | null>(null);
  const [useFileSettings, setUseFileSettings] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [syncHelpOpen, setSyncHelpOpen] = useState(false);
  // S6：连接（手机）——PC 后端地址
  const [apiBaseInput, setApiBaseInput] = useState("");
  // S6.6：访问令牌（lan 模式）与后端安全状态
  const [apiTokenInput, setApiTokenInput] = useState("");
  const [security, setSecurity] = useState<SecurityStatus | null>(null);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [connBusy, setConnBusy] = useState(false);
  const [connMsg, setConnMsg] = useState("");
  const [persist, setPersist] = useState<PersistStatus | null>(null);
  const [markers, setMarkers] = useState(getMarkers());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      const s = await getLearningSettings();
      setLearning(s);
      setNewTarget(String(s.dailyNewTarget));
      setReviewLimit(String(s.dailyReviewLimit));
      setChatRounds(String(await getSetting<number>("chatContextRounds", 10)));
      setPersist(await getPersistStatus());
    })();
  }, []);

  // S4：TTS 音色/语速（后端 tts.*）
  useEffect(() => {
    if (isMobile) return;
    void (async () => {
      try {
        const [voices, tts] = await Promise.all([listTtsVoices("en-US"), getTtsSettings()]);
        setTtsVoices(voices.voices);
        setTtsVoice(tts.voice || voices.default);
        setTtsRatePct(percentFromVoiceRate(tts.rate));
      } catch {
        /* 后端不可用：保持默认 */
      }
    })();
  }, [isMobile]);

  const saveTts = async () => {
    setTtsSaving(true);
    try {
      const res = await saveTtsSettings(ttsVoice, voiceRateFromPercent(ttsRatePct));
      setTtsVoice(res.voice);
      setTtsRatePct(percentFromVoiceRate(res.rate));
      setTtsDirty(false);
      toast("已保存，下次播报生效");
    } catch (err) {
      toast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setTtsSaving(false);
    }
  };

  /** S6.6：生成新令牌（仅本机可用）→ 回填输入框，需点 [保存] 才写入本机 */
  const rotateToken = async () => {
    setTokenBusy(true);
    try {
      const token = await generateApiToken();
      setApiTokenInput(token);
      setConnMsg(`已生成新令牌（${token.slice(0, 6)}…）：点 [保存] 后本机生效，并把完整令牌填到手机`);
      try {
        setSecurity(await fetchSecurityStatus());
      } catch {
        /* noop */
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setTokenBusy(false);
    }
  };

  const testConnection = async () => {
    setConnBusy(true);
    setConnMsg("");
    try {
      // S6-01：使用输入框地址即时测试（不必先保存）
      const target = joinApiUrl(apiBaseInput.trim(), "/api/health");
      const res = await fetch(target, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { version?: string };
      setConnMsg(`已连接：PC 后端 v${data.version ?? "?"}（${target}）`);
    } catch (err) {
      setConnMsg(
        `无法连接（${err instanceof Error ? err.message : String(err)}）：请确认 PC 后端已启动、手机与 PC 在同一 Wi-Fi，地址形如 http://192.168.x.x:8000` +
          (apiBaseInput.trim() ? "" : "（也可不连 PC：手机本地素材/背单词可离线使用）")
      );
    } finally {
      setConnBusy(false);
    }
  };

  useEffect(() => {
    void (async () => {
      const s = await getLearningSettings();
      setLearning(s);
      setNewTarget(String(s.dailyNewTarget));
      setReviewLimit(String(s.dailyReviewLimit));
      setChatRounds(String(await getSetting<number>("chatContextRounds", 10)));
      setPersist(await getPersistStatus());
      setApiBaseInput(getApiBase());
      setApiTokenInput(getApiToken());
      try {
        setSecurity(await fetchSecurityStatus());
      } catch {
        setSecurity(null);
      }
    })();
  }, []);

  const persistLabel = persist === null ? "检测中…" : !persist.supported ? "不支持" : persist.persisted === true ? "是" : persist.persisted === false ? "否" : "未知";

  const requestPersist = async () => {
    const status = await requestPersistentStorage();
    setPersist(status);
    toast(status.persisted ? "已获得持久化存储（浏览器不会再因存储压力清理本站数据）" : "浏览器未授予持久化（不影响使用，建议定期导出备份）");
  };

  const saveLearning = async () => {
    const n = Math.round(Number(newTarget));
    const r = Math.round(Number(reviewLimit));
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      toast("每日新词需在 1~100 之间");
      return;
    }
    if (!Number.isFinite(r) || r < 10 || r > 500) {
      toast("每日复习上限需在 10~500 之间");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveLearningSettings({ dailyNewTarget: n, dailyReviewLimit: r });
      setLearning(saved);
      toast("已保存，下次生成队列生效");
    } finally {
      setSaving(false);
    }
  };

  const doExport = async () => {
    const file = await buildExportFile();
    const name = exportFileName();
    const saved = await downloadExport(file, name);
    void saved;
    setMarkers(getMarkers());
    toast(`已导出 ${name}`);
  };

  const onFilePicked = async (file: File) => {
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const { file: parsed, plan } = await previewImport(raw);
      setImportData({ file: parsed, plan, fileName: file.name });
      setUseFileSettings(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast(`${msg}；如曾导出 learning-export-*.json，请选择该文件恢复`);
    }
  };

  const doImport = async () => {
    if (!importData) return;
    setImporting(true);
    try {
      const result = await applyImport(importData.file, useFileSettings);
      const extra = importData.plan.createdDeckIds.length > 0 ? `，新建词书 ${importData.plan.createdDeckIds.length} 本` : "";
      const buildCards = importData.plan.newCardKeys.length > 0 ? `，补建卡片 ${importData.plan.newCardKeys.length} 张` : "";
      toast(
        `导入完成：新增日志 ${result.logsAdded} 条，去重跳过 ${result.skipped} 条${buildCards}，错题本新增 ${result.wrongAdded} 条${extra}`
      );
      setImportOpen(false);
      setImportData(null);
    } catch (err) {
      toast(`导入失败，已自动恢复：${err instanceof Error ? err.message : String(err)}；如曾导出 learning-export-*.json，可选择该文件恢复`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <header>
        <h1 className="text-xl font-semibold md:text-2xl">设置</h1>
        <p className="mt-1 text-sm text-muted">外观 · 学习 · 对话 · 模型（PC）· 数据</p>
      </header>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">外观</h2>
        <p className="mt-1 text-xs text-muted">主题：跟随系统 / 亮色 / 暗色，本机持久化；顶栏太阳/月亮按钮与之联动。</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {MODE_ORDER.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setMode(item)}
              className={`rounded-btn border px-3 py-1.5 text-sm ${
                mode === item ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:bg-bg hover:text-text"
              }`}
            >
              {MODE_LABELS[item]}
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">学习</h2>
        <p className="mt-1 text-xs text-muted">与首页「设置目标」同源；保存后从下一次生成队列起生效。</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            每日新词目标（1~100）
            <input
              type="number"
              min={1}
              max={100}
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5"
            />
          </label>
          <label className="block text-sm">
            每日复习上限（10~500）
            <input
              type="number"
              min={10}
              max={500}
              value={reviewLimit}
              onChange={(e) => setReviewLimit(e.target.value)}
              className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5"
            />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void saveLearning()}
            disabled={saving || learning === null}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            保存
          </button>
          <span className="text-xs text-muted">学习模式：闪卡自评（一期固定）</span>
        </div>
      </section>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">对话（PC）</h2>
        <p className="mt-1 text-xs text-muted">
          聊天模型与语音能力在「模型」分区配置；TTS 播报音色/语速见下方「语音（TTS）」。
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label className="block">
            上下文轮数（2~20）
            <input
              type="number"
              min={2}
              max={20}
              value={chatRounds}
              onChange={(e) => {
                setChatRounds(e.target.value);
                setChatRoundsDirty(true);
              }}
              className="mt-1 w-24 rounded-btn border border-border bg-bg px-3 py-1.5"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const n = Math.round(Number(chatRounds));
              if (!Number.isFinite(n) || n < 2 || n > 20) {
                toast("上下文轮数需在 2~20 之间");
                return;
              }
              void setSetting("chatContextRounds", n).then(() => {
                setChatRoundsDirty(false);
                toast("已保存");
              });
            }}
            disabled={!chatRoundsDirty}
            className="rounded-btn bg-primary px-3 py-1.5 text-primary-fg disabled:opacity-50"
          >
            保存
          </button>
          <span className="text-xs text-muted">对话发送时附带最近 N 轮上下文</span>
        </div>

        {!isMobile ? (
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-medium">语音（TTS · edge-tts 在线）</p>
            <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
              <label className="block">
                音色
                <select
                  value={ttsVoice}
                  onChange={(e) => {
                    setTtsVoice(e.target.value);
                    setTtsDirty(true);
                  }}
                  className="mt-1 rounded-btn border border-border bg-bg px-2 py-1.5 text-sm"
                >
                  {ttsVoices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.label}
                    </option>
                  ))}
                  {ttsVoices.length === 0 && <option value={ttsVoice}>{ttsVoice}</option>}
                </select>
              </label>
              <label className="block">
                语速（-50%~+50%）
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={10}
                    value={ttsRatePct}
                    onChange={(e) => {
                      setTtsRatePct(Number(e.target.value));
                      setTtsDirty(true);
                    }}
                    className="w-40 accent-primary"
                  />
                  <span className="w-12 text-xs text-muted">{ttsRatePct > 0 ? `+${ttsRatePct}` : ttsRatePct}%</span>
                </div>
              </label>
              <button
                type="button"
                onClick={() => void saveTts()}
                disabled={!ttsDirty || ttsSaving}
                className="rounded-btn bg-primary px-3 py-1.5 text-primary-fg disabled:opacity-50"
              >
                {ttsSaving ? "保存中…" : "保存"}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-muted">保存后下次播报生效；断网时语音合成自动降级为文字。</p>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-muted">TTS 音色/语速设置仅 PC 端提供（手机端使用默认音色）。</p>
        )}
      </section>

      {!isMobile && <ModelSettingsSection />}

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">数据</h2>
        <p className="mt-1 text-xs text-muted">
          导出/导入为本地 JSON 文件（learning-export-YYYY-MM-DD.json，含 decks/cards/logs/wrongWords/settings）；导入按日志重算卡片状态、词表并集去重；导入前自动快照，可一键恢复。
        </p>
        <div className="mt-3 rounded-btn bg-bg p-3 text-xs leading-relaxed">
          <div>
            存储持久化：<span className="font-medium">{persistLabel}</span>
            {persist?.supported && persist.persisted === false && (
              <button
                type="button"
                onClick={() => void requestPersist()}
                className="ml-2 rounded-btn border border-primary/40 px-2 py-0.5 text-[11px] text-primary hover:bg-primary/10"
              >
                重新申请
              </button>
            )}
          </div>
          <div>上次导出：{markers.lastExport ? formatMarkerTime(markers.lastExport) : "未导出"}</div>
          <div>上次学习：{markers.lastStudy ? formatMarkerTime(markers.lastStudy) : "无记录"}</div>
          <p className="mt-2 text-amber-600">
            ⚠️ 学习数据仅存本机浏览器（IndexedDB）；清理浏览器「Cookie 及其他站点数据」、换浏览器或换访问地址都会丢失，请定期导出 learning-export-YYYY-MM-DD.json 备份。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSyncHelpOpen((v) => !v)}
          className="mt-3 text-xs text-muted hover:text-primary"
          aria-expanded={syncHelpOpen}
        >
          {syncHelpOpen ? "▾" : "▸"} 手机 ↔ PC 同步操作说明
        </button>
        {syncHelpOpen && (
          <div className="mt-2 space-y-1.5 rounded-btn bg-bg p-3 text-[11px] leading-relaxed text-muted">
            <p className="font-medium text-text">情形 A：手机 → PC（背单词数据接续）</p>
            <p>手机：设置→数据→[导出复习数据] → 用微信文件助手/USB/云盘传到 PC；PC：设置→数据→[导入复习数据] → 选择文件 → 预览 → 确认导入。</p>
            <p className="font-medium text-text">情形 B：PC → 手机（听力素材）</p>
            <p>PC：听力→素材库→[导出素材包]（zip）→ 传到手机；手机：听力→素材库→[导入素材包] → 精听/听写（手机端不提供导出）。</p>
            <p className="font-medium text-text">情形 C：PC → 手机（数据回传）</p>
            <p>PC 导出 learning-export-YYYY-MM-DD.json → 手机设置→数据→[导入复习数据]；两端各自保留日志，合并按 (cardKey, 时间) 去重并重算卡片。</p>
            <p className="text-amber-600">⚠️ 导出文件含完整学习记录（含自定义词表），请妥善保管；导入前会自动快照，可[恢复导入前备份]。</p>
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void doExport()}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            导出复习数据
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            导入复习数据
          </button>
          <button
            type="button"
            onClick={() => setConfirmRestore(true)}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            恢复导入前备份
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="rounded-btn border border-danger/40 px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
          >
            清除全部学习数据
          </button>
        </div>
      </section>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">连接（手机 / PWA）</h2>
        <p className="mt-1 text-xs text-muted">
          PC 浏览器默认同源无需填写；手机 App / PWA 需填写 PC 后端地址（局域网），如 <code>http://192.168.1.23:8000</code>。替换后立即生效，无需重建。
          仅「在线听 PC 素材 / 在线转写 / 导出素材包」依赖 PC；背单词与手机本地素材（下载/离线精听）不需要连接。
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="block min-w-[260px] flex-1">
            PC 后端地址
            <input
              value={apiBaseInput}
              onChange={(e) => {
                setApiBaseInput(e.target.value);
                setConnMsg("");
              }}
              placeholder="http://192.168.x.x:8000（留空=同源）"
              className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
            />
          </label>
          <button
            type="button"
            onClick={() => void testConnection()}
            disabled={connBusy}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text disabled:opacity-50"
          >
            {connBusy ? "检测中…" : "测试连接"}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
          <label className="block min-w-[260px] flex-1">
            访问令牌（lan 模式必填）
            <input
              value={apiTokenInput}
              onChange={(e) => {
                setApiTokenInput(e.target.value);
                setConnMsg("");
              }}
              placeholder="PC 上 dev.bat lan 启动时打印；本机/同源留空"
              className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            onClick={() => void rotateToken()}
            disabled={tokenBusy}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text disabled:opacity-50"
          >
            {tokenBusy ? "生成中…" : "生成令牌"}
          </button>
          <button
            type="button"
            onClick={() => {
              setApiBase(apiBaseInput);
              setApiToken(apiTokenInput);
              toast(
                apiTokenInput.trim()
                  ? "已保存 PC 地址与访问令牌（下次请求生效）"
                  : apiBaseInput.trim()
                    ? "已保存 PC 地址（未设置令牌：仅本机/lan 关闭时可用）"
                    : "已清除，使用同源"
              );
              setConnMsg("");
            }}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg"
          >
            保存
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          {security
            ? `模式：${security.lan_mode ? "局域网(lan)" : "本机"} · 令牌：${security.token_set ? "已设置" : "未设置"}${
                security.rate_limit_per_min > 0 ? ` · 限流：${security.rate_limit_per_min} 次/分钟` : " · 限流：关闭"
              }`
            : "模式：读取中…"}
        </p>
        {connMsg && (
          <p className={`mt-2 text-xs ${connMsg.startsWith("已连接") ? "text-success" : "text-danger"}`}>{connMsg}</p>
        )}
        {security?.lan_mode && !getApiToken() && (
          <p className="mt-2 text-[11px] text-amber-600">
            提示：当前后端是 lan 模式——手机/其他设备访问必须填写访问令牌（PC 本机访问无需令牌）。
          </p>
        )}
        {!getApiBase() && (
          <p className="mt-2 text-[11px] text-amber-600">提示：手机端留空表示同源——App 内同源地址无后端，请填写 PC 局域网地址后再使用对话/听力转写等联网功能。</p>
        )}
      </section>

      <Modal
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          setImportData(null);
        }}
        title="导入复习数据"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setImportOpen(false);
                setImportData(null);
              }}
              className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void doImport()}
              disabled={!importData || importing}
              className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
            >
              确认导入
            </button>
          </>
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onFilePicked(file);
            e.target.value = "";
          }}
        />
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-card border border-dashed border-border px-4 py-6 text-sm text-muted hover:border-primary/50 hover:text-primary"
          >
            {importData ? `已选择：${importData.fileName}` : "选择 learning-export.json 文件"}
          </button>

          {importData && (
            <div className="rounded-btn bg-bg p-3 text-xs leading-relaxed">
              <div className="mb-1 text-muted">
                来源：{importData.file.source.device === "phone" ? "手机" : "PC"}
                {importData.file.source.appVersion ? `（v${importData.file.source.appVersion}）` : ""} · 导出时间：
                {new Date(importData.file.exportedAt).toLocaleString("zh-CN")} · 文件版本 {importData.file.version}
              </div>
              {!Array.isArray(importData.file.wrongWords) && (
                <div className="mb-1 text-amber-600">旧版文件（不含错题本），错题本按 0 条处理</div>
              )}
              <div>新增日志 {importData.plan.newLogCount} 条 · 重复跳过 {importData.plan.duplicateLogCount} 条</div>
              <div>补建卡片 {importData.plan.newCardKeys.length} 张 · 新建自定义词书 {importData.plan.createdDeckIds.length} 本 · 错题本新增 {importData.plan.newWrongWordCount} 条</div>
              {importData.plan.deckWordAdds.length > 0 && (
                <div>词书词表新增：{importData.plan.deckWordAdds.map((w) => `+${w.added}`).join("、")} 词</div>
              )}
              <label className="mt-2 flex items-center gap-2">
                <input type="checkbox" checked={useFileSettings} onChange={(e) => setUseFileSettings(e.target.checked)} />
                使用文件中的学习设置（默认保留本地设置）
              </label>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmRestore}
        title="恢复导入前备份"
        message="将把全部学习数据恢复为最近一次导入前的快照。当前进度将被覆盖，确认恢复？"
        confirmLabel="恢复"
        onCancel={() => setConfirmRestore(false)}
        onConfirm={() => {
          setConfirmRestore(false);
          void hasSnapshot().then((ok) => {
            if (!ok) {
              toast("没有可用的导入前备份");
              return;
            }
            void restoreSnapshot().then((done) => toast(done ? "已恢复导入前备份" : "恢复失败"));
          });
        }}
      />

      <ConfirmDialog
        open={confirmClear}
        title="清除全部学习数据"
        message="将清空全部词书的复习记录并重置卡片为新卡（词表、收藏与生词本保留）。该操作不可撤销，进度将丢失，确认清除？"
        confirmLabel="清除"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          setConfirmClear(false);
          void clearAllLearning().then(() => toast("学习数据已清除"));
        }}
      />
    </section>
  );
}
