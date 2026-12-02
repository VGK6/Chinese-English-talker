/** S6.5 E2E：CDP 无头 Chrome 验证（音频绝对化 / 听写页加载音频 / 手机端下载页与本地素材 / 导出按钮）。
 *
 * 运行前提：
 *  - 后端 :8000（uvicorn app.main:app）与前端 :5173（npm run dev）已启动；
 *  - Chrome 以 --headless=new --remote-debugging-port=9223 --autoplay-policy=no-user-gesture-required 启动；
 *  - 使用独立 user-data-dir（干净 profile，避免真实用户数据）。
 */
const CDP_PORT = 9223;
const BASE = "http://127.0.0.1:5173";
const API = "http://127.0.0.1:8000";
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
  if (res.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(res.exceptionDetails).slice(0, 400));
  return res.result.value;
}
async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* poll */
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
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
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

  // 采集 <audio> 的 src 属性（usePlayer 用 new Audio()，不在 DOM 中）：包装构造器
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const Orig = window.Audio;
      window.__audioLog = [];
      window.Audio = function (src) {
        const el = new Orig(src);
        window.__audioLog.push(el);
        if (window.__audioLog.length > 20) window.__audioLog.shift();
        return el;
      };
      window.Audio.prototype = Orig.prototype;
    })();`,
  });

  // 取一个已转写的 PC 素材 id
  const materials = await (await fetch(`${API}/api/materials`)).json();
  const material = materials.find((m) => m.transcript_path) || materials[0];
  if (!material) throw new Error("后端没有素材，无法验证精听/听写");
  console.log("material:", material.id, material.title);

  // A. 精听页：模拟「手机 App 连接 PC」（apiBase 指向 PC）→ <audio src> 必须是绝对 URL
  await send("Page.navigate", { url: `${BASE}/words` });
  await sleep(1500);
  await evaluate(`localStorage.setItem("apiBase", ${JSON.stringify(API)})`, false);
  await send("Page.navigate", { url: `${BASE}/listening/player/${material.id}` });
  await sleep(3000);
  const playerSrc = await waitFor(
    () => evaluate(`(() => { const a = (window.__audioLog || []).at(-1); return a && a.getAttribute("src") ? a.getAttribute("src") : ""; })()`),
    12000,
    "精听页 audio src"
  );
  report(
    "精听页 <audio src> 绝对化（指向 PC 地址，FIX-M1）",
    String(playerSrc).startsWith(`${API}/api/materials/`),
    String(playerSrc).slice(0, 90)
  );
  await evaluate(`localStorage.removeItem("apiBase")`, false);

  // B. 听写页（直接打开/刷新）：加载素材音频并自动播放本句（FIX-M2）
  await send("Page.navigate", { url: `${BASE}/listening/dictation/${material.id}` });
  await sleep(3500);
  const dictationState = await waitFor(
    () =>
      evaluate(`(() => {
        const a = (window.__audioLog || []).at(-1);
        if (!a) return null;
        return { src: a.getAttribute("src") || "", paused: a.paused, time: a.currentTime };
      })()`),
    12000,
    "听写页 audio"
  );
  report(
    "听写页直接进入即加载素材音频（FIX-M2）",
    Boolean(dictationState && String(dictationState.src).includes(`/api/materials/${material.id}/audio`)),
    String(dictationState && dictationState.src).slice(0, 90)
  );
  report(
    "听写页进入句子自动播放（playSegment 有声）",
    Boolean(dictationState && dictationState.paused === false),
    `paused=${dictationState && dictationState.paused}`
  );

  // C. 手机视口：听力页 [下载素材] 入口 + PC 素材卡 [导出素材包] + 本地素材分区
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36" });
  await send("Page.navigate", { url: `${BASE}/listening` });
  await sleep(3000);
  const bodyText = await evaluate(`document.body.innerText`);
  report("手机端听力页有「下载素材」入口", bodyText.includes("下载素材"));
  report("手机端听力页有「本地素材」分区", bodyText.includes("本地素材"));
  const exportBtn = await evaluate(`Boolean(document.querySelector('button[aria-label="导出素材包"]'))`);
  report("手机端 PC 素材卡显示「导出素材包」按钮（FIX-M5）", exportBtn === true);

  // D. 手机端下载页：直连公网模式（LocalSearchPanel）
  await send("Page.navigate", { url: `${BASE}/listening/download` });
  await sleep(3000);
  const downloadText = await evaluate(`document.body.innerText`);
  report("手机端下载页直连公网（Internet Archive，不连 PC）", downloadText.includes("Internet Archive") && downloadText.includes("下载素材"));
  report("手机端下载页有搜索框与本地占用统计", downloadText.includes("本地素材") && Boolean(await evaluate(`Boolean(document.querySelector('input[type="search"]'))`)));

  // D2. PC 视口回归：下载页仍是原「经 PC 后端」视图（多源搜索 + 下载队列）
  await send("Emulation.clearDeviceMetricsOverride");
  await sleep(500);
  await send("Page.navigate", { url: `${BASE}/listening/download` });
  await sleep(2500);
  const pcDownloadText = await evaluate(`document.body.innerText`);
  report(
    "PC 下载页不回归（多源搜索 + 下载队列）",
    pcDownloadText.includes("下载队列") && pcDownloadText.includes("CET通"),
    pcDownloadText.slice(0, 60).replace(/\s+/g, " ")
  );
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  // E. 本地素材库：写入一条本地素材 → 列表可见 → 精听页识别为本地
  const injected = await evaluate(`(async () => {
    const mod = await import("/src/lib/materials-local.ts");
    const blob = new Blob([new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 0])], { type: "audio/mpeg" });
    const row = {
      id: "local-e2e01",
      title: "E2E 本地素材",
      source: "archive.org",
      sourceTag: "other",
      sourceUrl: "https://archive.org/download/e2e/e2e.mp3",
      durationMs: 3000,
      sizeBytes: blob.size,
      mimeType: "audio/mpeg",
      audioBlob: blob,
      createdAt: new Date().toISOString(),
    };
    await mod.saveLocalMaterial(row);
    return (await mod.listLocalMaterials()).some((r) => r.id === row.id);
  })()`);
  report("本地素材库写入成功（IndexedDB）", injected === true);

  await send("Page.navigate", { url: `${BASE}/listening` });
  await sleep(2500);
  const clicked = await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent.trim().startsWith("本地素材"));
    if (!btn) return false;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return true;
  })()`, false);
  await sleep(1200);
  const localListed = await evaluate(`document.body.innerText.includes("E2E 本地素材")`);
  report("手机端「本地素材」分区展示本地素材卡", clicked === true && localListed === true);

  await send("Page.navigate", { url: `${BASE}/listening/player/local-e2e01` });
  await sleep(2500);
  const localPlayer = await evaluate(`(() => {
    const text = document.body.innerText;
    const audio = (window.__audioLog || []).at(-1);
    return { badge: text.includes("本地"), hint: text.includes("该素材无字幕"), src: audio ? audio.getAttribute("src") || "" : "" };
  })()`);
  report("本地素材精听页：本地徽标 + 无字幕提示（Q1 方案 A）", localPlayer.badge === true && localPlayer.hint === true, JSON.stringify(localPlayer).slice(0, 120));
  report("本地素材音频 URL 为 blob URL（Web 回退）", String(localPlayer.src).startsWith("blob:"), String(localPlayer.src).slice(0, 60));

  // F. 清理：删除本地素材
  const cleaned = await evaluate(`(async () => {
    const mod = await import("/src/lib/materials-local.ts");
    await mod.deleteLocalMaterial("local-e2e01");
    const rows = await mod.listLocalMaterials();
    return rows.filter((r) => r.id === "local-e2e01").length === 0;
  })()`);
  report("本地素材删除（含元数据清理）", cleaned === true);

  // G. S5 导出回归（PC）：导出文件名 learning-export-YYYY-MM-DD.json
  await send("Emulation.clearDeviceMetricsOverride");
  await sleep(500);
  await send("Page.navigate", { url: `${BASE}/settings` });
  await sleep(3000);
  await evaluate(`(() => {
    window.__dl = [];
    if (!window.__dlPatched) {
      const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        window.__dl.push(this.download);
        orig.call(this);
      };
      window.__dlPatched = true;
    }
    return true;
  })()`, false);
  const exportClicked = await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent.includes("导出复习数据"));
    if (!btn) return false;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return true;
  })()`, false);
  const exportName = await waitFor(() => evaluate(`(window.__dl && window.__dl.length) ? window.__dl[0] : ""`), 10000, "S5 导出文件名");
  report("S5 导出不回归（learning-export-YYYY-MM-DD.json）", exportClicked === true && /^learning-export-\d{4}-\d{2}-\d{2}\.json$/.test(String(exportName)), String(exportName));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== S6.5 E2E：${results.length - failed.length} passed, ${failed.length} failed ===`);
  try {
    ws.close();
  } catch {
    /* noop */
  }
  // 显式退出，避免 WebSocket 让 node 进程挂住
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("E2E failed:", err);
  process.exitCode = 1;
});
