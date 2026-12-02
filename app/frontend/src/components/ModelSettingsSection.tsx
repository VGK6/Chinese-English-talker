import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderOpen, Loader2, Play, RefreshCw, ScanSearch, Square, Trash2 } from "lucide-react";
import {
  getResources,
  llamaStart,
  llamaStatus,
  llamaStop,
  ollamaModels,
  openFolder,
  probeModels,
  saveResources,
  type LlamaStatus,
  type Resources,
} from "../lib/chat-api";
import ConfirmDialog from "./ConfirmDialog";
import { toast } from "./Toast";

const DEFAULTS: Resources = {
  llm_source: "cloud",
  cloud: { base_url: "https://api.deepseek.com/v1", api_key: "", model: "deepseek-chat" },
  llama_cpp_path: "",
  llm_model_dir: "",
  llm_model: "",
  llama_server_port: 8080,
  ollama_base_url: "http://127.0.0.1:11434",
  ollama_model: "",
  asr_model_dir: "",
  asr_model: "small",
};

const MASK = "••••••••";

/** 设置→模型分区（S3 · 蓝图 §7.2）：LLM 三来源 + llama.cpp 启停 + Ollama 检测 + ASR 目录 */
export default function ModelSettingsSection() {
  const [form, setForm] = useState<Resources>(DEFAULTS);
  const [saved, setSaved] = useState<Resources>(DEFAULTS);
  const [llama, setLlama] = useState<LlamaStatus | null>(null);
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ollamaList, setOllamaList] = useState<string[]>([]);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [ggufList, setGgufList] = useState<{ name: string; path: string }[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const view = await getResources();
      setForm(view.resources);
      setSaved(view.resources);
      setLlama(view.llama);
      setLlmConfigured(view.llm_configured);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 运行中轮询状态
  useEffect(() => {
    if (!llama?.running) return;
    const timer = window.setInterval(() => {
      void llamaStatus().then(setLlama).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [llama?.running]);

  const patch = (next: Partial<Resources>) => setForm((prev) => ({ ...prev, ...next }));
  const patchCloud = (next: Partial<Resources["cloud"]>) =>
    setForm((prev) => ({ ...prev, cloud: { ...prev.cloud, ...next } }));

  const doSave = async () => {
    setBusy("save");
    try {
      const view = await saveResources(form);
      setForm(view.resources);
      setSaved(view.resources);
      setLlama(view.llama);
      setLlmConfigured(view.llm_configured);
      toast("已保存，下次请求生效");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const detectExe = async () => {
    setBusy("detect");
    try {
      const res = await probeModels("llama_exe");
      if (res.paths && res.paths.length > 0) {
        patch({ llama_cpp_path: res.paths[0] });
        toast(`已探测到引擎：${res.paths[0]}`);
      } else {
        toast("未找到 llama-server.exe，请手动填写引擎路径");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const scanModels = async () => {
    if (!form.llm_model_dir.trim()) {
      toast("请先填写模型目录");
      return;
    }
    setBusy("scan");
    try {
      const res = await probeModels("gguf", form.llm_model_dir.trim());
      const models = res.models ?? [];
      setGgufList(models);
      if (models.length === 0) toast("该目录未找到 .gguf 模型");
      else {
        patch({ llm_model: models[0].path });
        toast(`扫描到 ${models.length} 个模型`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const detectOllama = async () => {
    setBusy("ollama");
    setOllamaError(null);
    try {
      const res = await ollamaModels(form.ollama_base_url.trim() || undefined);
      setOllamaList(res.models);
      if (!res.ok) {
        setOllamaError(res.error ?? "Ollama 不可达");
        return;
      }
      if (res.models.length === 0) toast("Ollama 已连接，但未安装模型");
      else if (!form.ollama_model) patch({ ollama_model: res.models[0] });
    } catch (err) {
      setOllamaError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const scanAsr = async () => {
    const dir = form.asr_model_dir.trim();
    if (!dir) {
      toast("请先填写 ASR 模型目录");
      return;
    }
    setBusy("asr");
    try {
      const res = await probeModels("asr_dir", dir);
      const models = res.models ?? [];
      if (models.length === 0) {
        toast("该目录未找到 faster-whisper 模型（缺少 model.bin）");
        return;
      }
      const first = models[0].path;
      const parent = first.replace(/[\\/][^\\/]+$/, "");
      patch({ asr_model_dir: parent !== first ? parent : dir, asr_model: models.some((m) => m.name.includes("medium")) ? "medium" : "small" });
      toast(`扫描到 ${models.length} 个 ASR 模型：${models.map((m) => m.name).join("、")}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const startLlama = async () => {
    if (dirty) {
      toast("启动使用已保存的配置：当前有未保存修改，请先点 [保存]");
    }
    setBusy("start");
    try {
      const status = await llamaStart();
      setLlama(status);
      toast(status.running ? `llama-server 已启动（PID ${status.pid}）` : "llama-server 已启动");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const stopLlama = async () => {
    setBusy("stop");
    try {
      setLlama(await llamaStop());
      toast("llama-server 已停止");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const openPath = async (path: string) => {
    if (!path.trim()) {
      toast("请先填写目录");
      return;
    }
    try {
      await openFolder(path.trim());
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const resetDefaults = async () => {
    setConfirmReset(false);
    const restore: Resources = { ...DEFAULTS, cloud: { ...DEFAULTS.cloud } };
    setBusy("reset");
    try {
      const view = await saveResources(restore);
      setForm(view.resources);
      setSaved(view.resources);
      toast("已恢复默认（路径已清空，云端 base_url 保留默认）");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  if (!loaded) {
    return (
      <section className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
        <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> 正在加载模型配置…
      </section>
    );
  }

  return (
    <section className="rounded-card border border-border bg-surface p-4">
      <h2 className="text-sm font-medium">模型（PC）</h2>
      <p className="mt-1 text-xs text-muted">配置对话与语音使用的模型资源；本机未安装的模型可不配置。保存后下次请求生效。</p>

      {/* 一、LLM 来源 */}
      <div className="mt-4 rounded-btn border border-border p-3">
        <h3 className="text-xs font-medium">一、对话大模型（LLM）</h3>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          {(
            [
              { value: "cloud", label: "云端 API" },
              { value: "llamacpp", label: "本地 llama.cpp" },
              { value: "ollama", label: "本地 Ollama" },
            ] as const
          ).map((item) => (
            <label key={item.value} className="flex items-center gap-1.5">
              <input type="radio" name="llm-source" checked={form.llm_source === item.value} onChange={() => patch({ llm_source: item.value })} />
              {item.label}
            </label>
          ))}
        </div>

        {form.llm_source === "cloud" && (
          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
            <label className="block">
              服务地址 base_url
              <input
                value={form.cloud.base_url}
                onChange={(e) => patchCloud({ base_url: e.target.value })}
                placeholder="https://api.deepseek.com/v1"
                className="mt-1 w-full rounded-btn border border-border bg-bg px-2 py-1.5"
              />
            </label>
            <label className="block">
              API Key
              <input
                type="password"
                value={form.cloud.api_key === MASK ? "" : form.cloud.api_key}
                onChange={(e) => patchCloud({ api_key: e.target.value })}
                placeholder={saved.cloud.api_key ? "已保存（留空保持不变）" : "sk-..."}
                className="mt-1 w-full rounded-btn border border-border bg-bg px-2 py-1.5"
              />
            </label>
            <label className="block sm:col-span-2">
              模型名称
              <input
                value={form.cloud.model}
                onChange={(e) => patchCloud({ model: e.target.value })}
                placeholder="deepseek-chat"
                className="mt-1 w-full rounded-btn border border-border bg-bg px-2 py-1.5"
              />
            </label>
            <p className="text-[11px] text-muted sm:col-span-2">
              安全提示（S6.6）：修改服务地址后必须重新输入 API Key（后端会拒绝"改地址 + 沿用已保存密钥"，防止密钥被转发到其他服务器）。
            </p>
          </div>
        )}

        {form.llm_source === "llamacpp" && (
          <div className="mt-3 grid gap-2 text-xs">
            <label className="block">
              引擎路径（llama-server.exe）
              <div className="mt-1 flex gap-2">
                <input
                  value={form.llama_cpp_path}
                  onChange={(e) => patch({ llama_cpp_path: e.target.value })}
                  placeholder="D:\llamacpp\bin\llama-b10731-bin-win-cpu-x64\llama-server.exe"
                  className="w-full rounded-btn border border-border bg-bg px-2 py-1.5"
                />
                <button type="button" onClick={() => void detectExe()} disabled={busy === "detect"} className="shrink-0 rounded-btn border border-border px-2 py-1.5 hover:bg-bg">
                  {busy === "detect" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "自动探测"}
                </button>
              </div>
            </label>
            <label className="block">
              模型目录
              <div className="mt-1 flex flex-wrap gap-2">
                <input
                  value={form.llm_model_dir}
                  onChange={(e) => patch({ llm_model_dir: e.target.value })}
                  placeholder="D:\llamacpp\models"
                  className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-2 py-1.5"
                />
                <button type="button" onClick={() => void openPath(form.llm_model_dir)} className="rounded-btn border border-border px-2 py-1.5">
                  <FolderOpen className="mr-0.5 inline h-3.5 w-3.5" /> 打开
                </button>
                <button type="button" onClick={() => void scanModels()} disabled={busy === "scan"} className="rounded-btn border border-border px-2 py-1.5">
                  {busy === "scan" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "扫描"}
                </button>
              </div>
            </label>
            <label className="block">
              模型名称
              <div className="mt-1 flex flex-wrap gap-2">
                <input
                  value={form.llm_model}
                  onChange={(e) => patch({ llm_model: e.target.value })}
                  placeholder="D:\llamacpp\models\Qwen3-8B-Q4_K_M.gguf"
                  className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-2 py-1.5"
                />
                {ggufList.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => patch({ llm_model: e.target.value })}
                    className="rounded-btn border border-border bg-surface px-2 py-1.5"
                  >
                    <option value="">选择扫描结果…</option>
                    {ggufList.map((m) => (
                      <option key={m.path} value={m.path}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5">
                端口
                <input
                  type="number"
                  value={form.llama_server_port}
                  onChange={(e) => patch({ llama_server_port: Number(e.target.value) || 8080 })}
                  className="w-20 rounded-btn border border-border bg-bg px-2 py-1.5"
                />
              </label>
              <span className="flex items-center gap-1.5">
                <span className={`inline-block h-2 w-2 rounded-full ${llama?.running ? "bg-success" : "bg-muted"}`} />
                {llama?.running ? `运行中（PID ${llama.pid}，端口 ${llama.port}${llama.ready ? "，就绪" : "，启动中"}）` : "未启动"}
              </span>
              <button
                type="button"
                onClick={() => void llamaStatus().then(setLlama).catch(() => undefined)}
                className="rounded-btn border border-border px-2 py-1"
                title="刷新状态"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void startLlama()} disabled={busy === "start"} className="flex items-center gap-1 rounded-btn bg-primary px-2.5 py-1.5 text-primary-fg disabled:opacity-50">
                {busy === "start" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} 启动服务
              </button>
              <button type="button" onClick={() => void stopLlama()} disabled={busy === "stop" || !llama?.running} className="flex items-center gap-1 rounded-btn border border-danger/40 px-2.5 py-1.5 text-danger disabled:opacity-50">
                {busy === "stop" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />} 停止服务
              </button>
              <span className="text-[11px] text-muted">提示：[启动服务] 使用已保存的配置（改完请先 [保存]）；退出软件会自动停止</span>
            </div>
          </div>
        )}

        {form.llm_source === "ollama" && (
          <div className="mt-3 grid gap-2 text-xs">
            <div className="flex flex-wrap gap-2">
              <input
                value={form.ollama_base_url}
                onChange={(e) => patch({ ollama_base_url: e.target.value })}
                placeholder="http://127.0.0.1:11434"
                className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-2 py-1.5"
              />
              <button type="button" onClick={() => void detectOllama()} disabled={busy === "ollama"} className="flex items-center gap-1 rounded-btn border border-border px-2 py-1.5">
                {busy === "ollama" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />} 检测 Ollama
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={form.ollama_model} onChange={(e) => patch({ ollama_model: e.target.value })} className="rounded-btn border border-border bg-surface px-2 py-1.5">
                <option value="">选择模型…</option>
                {ollamaList.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                {form.ollama_model && !ollamaList.includes(form.ollama_model) && <option value={form.ollama_model}>{form.ollama_model}</option>}
              </select>
              <input
                value={form.ollama_model}
                onChange={(e) => patch({ ollama_model: e.target.value })}
                placeholder="或手动填写，如 qwen3:8b"
                className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-2 py-1.5"
              />
            </div>
            {ollamaError && <p className="text-[11px] text-danger">{ollamaError}（请先启动 ollama serve）</p>}
          </div>
        )}
      </div>

      {/* 二、ASR */}
      <div className="mt-3 rounded-btn border border-border p-3">
        <h3 className="text-xs font-medium">二、语音识别（ASR）模型</h3>
        <p className="mt-1 text-[11px] text-muted">用于听力转写（路径改为动态配置，不再依赖 D: 硬编码）。</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <input
            value={form.asr_model_dir}
            onChange={(e) => patch({ asr_model_dir: e.target.value })}
            placeholder="D:\lm_mutiple_sessitive\asr"
            className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-2 py-1.5"
          />
          <button type="button" onClick={() => void openPath(form.asr_model_dir)} className="rounded-btn border border-border px-2 py-1.5">
            <FolderOpen className="mr-0.5 inline h-3.5 w-3.5" /> 打开
          </button>
          <button type="button" onClick={() => void scanAsr()} disabled={busy === "asr"} className="rounded-btn border border-border px-2 py-1.5">
            {busy === "asr" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "扫描"}
          </button>
          <select
            value={form.asr_model}
            onChange={(e) => patch({ asr_model: e.target.value as Resources["asr_model"] })}
            className="rounded-btn border border-border bg-surface px-2 py-1.5"
          >
            <option value="small">small</option>
            <option value="medium">medium</option>
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void doSave()} disabled={busy === "save"} className="flex items-center gap-1 rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50">
          {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} 保存
        </button>
        <button type="button" onClick={() => setConfirmReset(true)} disabled={busy === "reset"} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
          <Trash2 className="h-4 w-4" /> 恢复默认
        </button>
        {dirty && <span className="text-xs text-amber-600">有未保存修改</span>}
        {llmConfigured === false && <span className="text-xs text-danger">当前未配置完成，对话不可用</span>}
        {llmConfigured === true && <span className="text-xs text-success">已配置，对话可用</span>}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="恢复默认"
        message="将清空全部引擎路径/模型目录/模型名（云端 base_url 保留默认），并立即保存。确认恢复默认？"
        confirmLabel="恢复默认"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => void resetDefaults()}
      />
    </section>
  );
}
