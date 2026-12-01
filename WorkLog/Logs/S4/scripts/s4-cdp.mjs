/** S4 E2E：CDP 无头 Chrome 验证（录音/回填/播报/设置/降级）。Node 24 内置 WebSocket。 */
const CDP_PORT = 9223;
const BASE = "http://127.0.0.1:5173";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let seq = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression, awaitPromise = true) {
  const res = await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
  if (res.exceptionDetails) {
    throw new Error("evaluate failed: " + JSON.stringify(res.exceptionDetails).slice(0, 500));
  }
  return res.result.value;
}

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      /* keep polling */
    }
    if (Date.now() - start > timeoutMs) throw new Error("timeout: " + label);
    await sleep(300);
  }
}

const results = [];
function report(name, ok, extra = "") {
  results.push({ name, ok, extra });
  console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : ""));
}

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const page = targets.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  };
  await send("Runtime.enable");
  await send("Page.enable");
  const errors = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params.exceptionDetails.text || "exception");
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push("console.error: " + JSON.stringify(msg.params.args?.[0]?.value ?? "").slice(0, 200));
    }
  });

  // A. 设置页 TTS 区（PC）
  await send("Page.navigate", { url: `${BASE}/settings` });
  await sleep(2500);
  const hasTtsBlock = await evaluate(`document.body.innerText.includes("语音（TTS")`);
  report("设置页显示 TTS 语音区", hasTtsBlock);
  const voiceOptions = await evaluate(`Array.from(document.querySelectorAll("select")).map(s => Array.from(s.options).map(o => o.value)).flat()`);
  report("音色列表来自后端", Array.isArray(voiceOptions) && voiceOptions.includes("en-US-AriaNeural"), JSON.stringify(voiceOptions));

  // 切换音色 + 语速并保存
  await evaluate(`(() => {
    const sel = Array.from(document.querySelectorAll("select")).find(s => Array.from(s.options).some(o => o.value === "en-US-GuyNeural"));
    if (!sel) return "no-select";
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
    setter.call(sel, "en-US-GuyNeural");
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    const range = document.querySelector('input[type="range"]');
    const rsetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    rsetter.call(range, "20");
    range.dispatchEvent(new Event("input", { bubbles: true }));
    const row = document.querySelector('input[type="range"]').closest("label").parentElement; const btn = Array.from(row.querySelectorAll("button")).find(b => b.textContent.trim() === "保存");
    btn.click();
    return "clicked";
  })()`, false);
  const toastText = await waitFor(
    () => evaluate(`document.body.innerText.match(/已保存，下次播报生效/)?.[0] ?? ""`),
    5000,
    "TTS 保存 toast"
  );
  report("保存 TTS 设置 toast", Boolean(toastText));
  const saved = await evaluate(`fetch("/api/settings/tts").then(r => r.json())`);
  report("后端 tts.* 已保存", saved.voice === "en-US-GuyNeural" && Math.abs(saved.rate - 1.2) < 1e-6, JSON.stringify(saved));
  // 恢复默认音色（不改用户配置）
  await evaluate(`fetch("/api/settings/tts", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({voice:"en-US-AriaNeural", rate:1.0})}).then(r => r.json())`);

  // B. 对话页：输入区/录音/语音回复开关
  await send("Page.navigate", { url: `${BASE}/chat/daily` });
  await sleep(2500);
  const micTitle = await evaluate(`document.querySelector('button[title*="点击开始录音"]')?.title ?? ""`);
  report("对话页 🎤 按钮存在", Boolean(micTitle), micTitle);
  const hasVoiceReply = await evaluate(`document.body.innerText.includes("语音回复（自动播报）")`);
  report("语音回复开关存在", hasVoiceReply);

  // C. 文字对话（假 LLM）→ 🔊 播报
  await evaluate(`(() => {
    const ta = document.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, "Hello, how are you?");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    const sendBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("发送"));
    sendBtn.click();
    return "sent";
  })()`, false);
  const assistantText = await waitFor(
    () => evaluate(`document.body.innerText.includes("Hello, nice to meet you.") ? "ok" : ""`),
    20000,
    "assistant 回复"
  );
  report("对话回复渲染（S3 回归）", Boolean(assistantText));
  // 点击助手消息的“语音”按钮
  await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "语音");
    if (!btn) return false;
    btn.click();
    return true;
  })()`, false);
  const playing = await waitFor(
    () => evaluate(`Array.from(document.querySelectorAll("button")).some(b => b.textContent.trim() === "停止") ? "playing" : ""`),
    15000,
    "TTS 播放中"
  );
  report("🔊 点击后进入播放（停止态）", Boolean(playing));
  const stopped = await waitFor(
    () => evaluate(`Array.from(document.querySelectorAll("button")).some(b => b.textContent.trim() === "停止") ? "" : "done"`),
    30000,
    "TTS 播放结束"
  );
  report("🔊 播放结束回到语音态", Boolean(stopped));

  // D. 录音（假麦克风）：开始 → 取消；再录 → ASR 422 降级 toast
  await evaluate(`document.querySelector('button[title*="点击开始录音"]').click()`, false);
  const recordingShown = await waitFor(
    () => evaluate(`document.body.innerText.includes("录音中") ? "recording" : ""`),
    8000,
    "录音中状态"
  );
  report("点击 🎤 进入录音态", Boolean(recordingShown));
  const timerTick = await waitFor(
    () => evaluate(`/录音中\\s+00:0[1-9]/.test(document.body.innerText) ? "tick" : ""`),
    5000,
    "录音计时"
  );
  report("录音计时走动", Boolean(timerTick));
  await evaluate(`(() => {
    const cancel = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("取消"));
    if (!cancel) return false;
    cancel.click();
    return true;
  })()`, false);
  const cancelled = await waitFor(
    () => evaluate(`document.body.innerText.includes("录音中") ? "" : "idle"`),
    5000,
    "取消录音"
  );
  report("[取消] 丢弃录音", Boolean(cancelled));

  // 再录 1.2s 结束 → 上传 ASR（假麦克风静音 → 422 提示 / 或识别文本回填）
  await evaluate(`document.querySelector('button[title*="点击开始录音"]').click()`, false);
  await waitFor(() => evaluate(`document.body.innerText.includes("录音中") ? "r" : ""`), 8000, "录音中（第二段）");
  await sleep(1500);
  await evaluate(`document.querySelector('button[title*="点击开始录音"]').click()`, false);
  const asrOutcome = await waitFor(
    () => evaluate(
      `(document.body.innerText.match(/未识别到语音|语音识别失败|网络|HTTP \\d+/)?.[0] ?? "") || (document.querySelector("textarea")?.value.trim() ? "text:" + document.querySelector("textarea").value.trim() : "")`
    ),
    40000,
    "ASR 结果"
  );
  report("录音结束 → ASR 返回（文本或中文降级提示）", Boolean(asrOutcome), String(asrOutcome).slice(0, 120));
  const backIdle = await waitFor(
    () => evaluate(`document.body.innerText.includes("录音中") ? "" : "idle"`),
    5000,
    "回到空闲"
  );
  report("录音流程结束回到空闲", Boolean(backIdle));

  // E. 语音回复开关 + 自动播报
  await evaluate(`(() => {
    const cb = Array.from(document.querySelectorAll("input[type=checkbox]")).find(c => c.parentElement.innerText.includes("语音回复"));
    if (!cb) return false;
    cb.click();
    const ta = document.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, "I am fine, thank you.");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("发送")).click();
    return true;
  })()`, false);
  const autoPlaying = await waitFor(
    () => evaluate(`Array.from(document.querySelectorAll("button")).some(b => b.textContent.trim() === "停止") ? "auto" : ""`),
    20000,
    "自动播报"
  );
  report("语音回复开启 → 自动播报", Boolean(autoPlaying));

  // F. 控制台错误收集
  report("浏览器无 JS 异常", errors.length === 0, errors.slice(0, 3).join(" | "));

  const failed = results.filter((r) => !r.ok);
  console.log("\n=== S4 E2E：" + (results.length - failed.length) + " passed, " + failed.length + " failed ===");
  return failed.length === 0 ? 0 : 1;
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error("E2E ERROR:", err.message);
  process.exit(2);
});