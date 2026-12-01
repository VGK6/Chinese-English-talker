/** S3 对话/纠错/RAG/模型资源 API 客户端（相对路径 /api，走 Vite 代理） */

export interface ChatMessageInput {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface RagHit {
  text: string;
  source: string;
  materialId: string;
}

export interface ConversationInfo {
  id: string;
  scene: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface StoredMessage {
  id?: number;
  role: "user" | "assistant";
  text_en: string;
  text_zh: string;
  audio_path: string | null;
  created_at: string;
}

export interface CorrectionItem {
  type: string;
  original: string;
  suggestion: string;
  explanation: string;
}

export interface TranslationResult {
  score: number;
  errors: { type: string; span: string; suggestion: string; explanation: string }[];
  reference: string;
  keyPoints: string[];
  /** S3.5：拒答/未翻译/与原文无关 → true（前端显示"未完成翻译"） */
  incomplete?: boolean;
}

export interface Resources {
  llm_source: "cloud" | "llamacpp" | "ollama";
  cloud: { base_url: string; api_key: string; model: string };
  llama_cpp_path: string;
  llm_model_dir: string;
  llm_model: string;
  llama_server_port: number;
  ollama_base_url: string;
  ollama_model: string;
  asr_model_dir: string;
  asr_model: "small" | "medium";
}

export interface LlamaStatus {
  running: boolean;
  pid: number | null;
  port: number;
  ready: boolean;
  message?: string;
}

export interface ResourcesView {
  resources: Resources;
  llm_configured: boolean;
  llama: LlamaStatus;
  asr_ready: boolean;
  /** S4：edge-tts 可导入（🔊 可用性） */
  tts_ready: boolean;
}

export interface PracticeQuestion {
  source: string;
  reference: string;
  keyPoints: string[];
  direction: "zh2en" | "en2zh";
  difficulty: "cet4" | "cet6" | "ky";
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, init);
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
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function jsonInit(payload: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
}

/** 解析一个 SSE 块（event/data 行），用于流式对话；导出便于单测 */
export function parseSseBlock(raw: string): { event: string; data: unknown } | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data:")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      continue;
    }
    dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  const payload = dataLines.join("\n");
  try {
    return { event, data: JSON.parse(payload) };
  } catch {
    return { event, data: payload };
  }
}

export interface ChatStreamHandlers {
  onMeta?: (conversationId: string) => void;
  onRefs?: (hits: RagHit[]) => void;
  onDelta: (delta: string) => void;
  onError?: (message: string) => void;
  onDone: (fullText: string) => void;
}

/** SSE 流式对话（fetch + ReadableStream；abort 即停止） */
export async function streamChat(
  body: { messages: ChatMessageInput[]; system_prompt?: string; scene?: string; targets?: string[]; conversation_id?: string | null },
  signal: AbortSignal,
  handlers: ChatStreamHandlers
): Promise<void> {
  const res = await fetch("/api/chat", { ...jsonInit(body), signal });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      /* noop */
    }
    throw new Error(detail);
  }
  if (!res.body) throw new Error("当前浏览器不支持流式响应");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.search(/\r?\n\r?\n/);
    while (idx >= 0) {
      const rawBlock = buffer.slice(0, idx);
      const sep = buffer.match(/\r?\n\r?\n/);
      buffer = buffer.slice(idx + (sep ? sep[0].length : 2));
      const block = parseSseBlock(rawBlock);
      if (block) {
        const data = block.data as Record<string, unknown>;
        if (block.event === "meta") handlers.onMeta?.(String(data.conversationId ?? ""));
        else if (block.event === "refs") handlers.onRefs?.((data.hits as RagHit[]) ?? []);
        else if (block.event === "delta") handlers.onDelta(String(data.delta ?? ""));
        else if (block.event === "error") handlers.onError?.(String(data.message ?? "对话失败"));
        else if (block.event === "done") handlers.onDone(String(data.text ?? ""));
      }
      idx = buffer.search(/\r?\n\r?\n/);
    }
  }
}

export async function listConversations(scene?: string): Promise<ConversationInfo[]> {
  const query = scene ? `?scene=${encodeURIComponent(scene)}` : "";
  const data = await request<{ conversations: ConversationInfo[] }>(`/api/conversations${query}`);
  return data.conversations;
}

export async function getConversation(id: string): Promise<{ conversation: ConversationInfo; messages: StoredMessage[] }> {
  return request(`/api/conversations/${encodeURIComponent(id)}`);
}

export async function correctChat(text: string): Promise<CorrectionItem[]> {
  const data = await request<{ items: CorrectionItem[] }>("/api/correct", jsonInit({ text, type: "chat" }));
  return data.items;
}

/** S3.5：翻译批改请求载荷（导出便于单测：必须携带原句 source） */
export function buildTranslationPayload(
  text: string,
  source: string,
  reference: string | undefined,
  direction: "zh2en" | "en2zh",
  difficulty: "cet4" | "cet6" | "ky"
): {
  text: string;
  type: "translation";
  source: string;
  reference?: string;
  direction: "zh2en" | "en2zh";
  difficulty: "cet4" | "cet6" | "ky";
} {
  const payload: { text: string; type: "translation"; source: string; reference?: string; direction: "zh2en" | "en2zh"; difficulty: "cet4" | "cet6" | "ky" } = {
    text,
    type: "translation",
    source,
    direction,
    difficulty,
  };
  if (reference) payload.reference = reference;
  return payload;
}

export async function correctTranslation(
  text: string,
  source: string,
  reference: string | undefined,
  direction: "zh2en" | "en2zh",
  difficulty: "cet4" | "cet6" | "ky"
): Promise<TranslationResult> {
  return request("/api/correct", jsonInit(buildTranslationPayload(text, source, reference, direction, difficulty)));
}

export async function nextPracticeQuestion(
  direction: "zh2en" | "en2zh",
  difficulty: "cet4" | "cet6" | "ky"
): Promise<PracticeQuestion> {
  return request("/api/practice/next", jsonInit({ direction, difficulty }));
}

export async function ragQuery(q: string, limit = 5): Promise<RagHit[]> {
  const data = await request<{ hits: RagHit[] }>("/api/rag/query", jsonInit({ q, limit }));
  return data.hits;
}

export async function getResources(): Promise<ResourcesView> {
  return request("/api/settings/resources");
}

export async function saveResources(resources: Resources): Promise<ResourcesView> {
  return request("/api/settings/resources", jsonInit({ resources }));
}

export interface ProbeResult {
  kind: string;
  paths?: string[];
  found?: boolean;
  dir?: string;
  models?: { name: string; path: string; size?: number }[];
}

export async function probeModels(kind: "llama_exe" | "gguf" | "asr_dir", path?: string): Promise<ProbeResult> {
  return request("/api/models/probe", jsonInit({ kind, path }));
}

export async function llamaStatus(): Promise<LlamaStatus> {
  return request("/api/models/llama/status");
}

export async function llamaStart(): Promise<LlamaStatus> {
  return request("/api/models/llama/start", { method: "POST" });
}

export async function llamaStop(): Promise<LlamaStatus> {
  return request("/api/models/llama/stop", { method: "POST" });
}

export async function ollamaModels(baseUrl?: string): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const q = baseUrl ? `?base_url=${encodeURIComponent(baseUrl)}` : "";
  return request(`/api/models/ollama${q}`);
}

export async function openFolder(path: string): Promise<{ ok: boolean }> {
  return request("/api/models/open_folder", jsonInit({ path }));
}

// —— S4 语音（T4.1/T4.2/T4.6）——

export interface TtsVoice {
  name: string;
  label: string;
  default?: boolean;
}

export interface TtsSettings {
  voice: string;
  rate: number;
  default_voice?: string;
}

/** 音色列表（后端静态表，不联网） */
export async function listTtsVoices(lang = "en-US"): Promise<{ voices: TtsVoice[]; default: string }> {
  return request(`/api/tts/voices?lang=${encodeURIComponent(lang)}`);
}

export async function getTtsSettings(): Promise<TtsSettings> {
  return request("/api/settings/tts");
}

export async function saveTtsSettings(voice: string, rate: number): Promise<TtsSettings & { ok: true }> {
  return request("/api/settings/tts", jsonInit({ voice, rate }));
}

/** 上传短录音（webm/wav…）→ 转写文本；失败抛中文错误 */
export async function transcribeAudio(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("audio_file", blob, "recording.webm");
  const res = await fetch("/api/asr", { method: "POST", body: form });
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
  const data = (await res.json()) as { text?: string };
  return String(data.text ?? "").trim();
}

/** edge-tts 合成 mp3 Blob（失败抛中文错误，调用方静默降级） */
export async function synthesizeSpeech(text: string, voice: string, rate: number): Promise<Blob> {
  const res = await fetch("/api/tts", jsonInit({ text, voice, rate }));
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
  return res.blob();
}
