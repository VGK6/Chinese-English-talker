/** S6.6 安全 E2E（脚本化，无浏览器也可跑；含 CDP 设置页令牌 UI 校验）。
 *
 * 覆盖（对应 T11R）：
 *  1) 默认零暴露：默认模式后端只监听 127.0.0.1 → 用本机局域网 IP 连接被拒；
 *  2) 令牌：lan 模式（CET_LAN=1 + server.api_token）下 非本机 无令牌 → 401、带令牌（头/查询参数）→ 200，
 *     /api/health 免令牌，本机（127.0.0.1）免令牌；
 *  3) SEC-05：lan 模式 /docs、/openapi.json → 404；
 *  4) SEC-07：限流阈值 3 → 第 4 次 429；
 *  5) SEC-02：恶意素材包（id 穿越）→ 拒绝且不越界写入；
 *  6) SEC-03：llama_cpp_path 指向非 llama-server → 400；
 *  7) SEC-04：改 base_url + 掩码 key → 400；
 *  8) 前端：安装 fetch 重写后 /api 请求自动带 X-Auth-Token（回显服务器校验）。
 *
 * 前提：app/backend/.venv 可用；app/frontend 依赖已装（CDP 部分需要 vite）。
 * 运行：node WorkLog/Logs/S6.6/scripts/s6.6-security.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = "D:/software-develop/Chinese-English_talker";
const BACKEND = path.join(ROOT, "app/backend");
const PY = path.join(BACKEND, ".venv/Scripts/python.exe");
const CONFIG = path.join(BACKEND, "config.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function report(name, ok, extra = "") {
  results.push({ name, ok, extra });
  console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : ""));
}

function lanIPv4() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr && addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  return null;
}

async function httpJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function waitHealth(base, timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    try {
      const r = await httpJson(`${base}/api/health`);
      if (r.status === 200) return true;
    } catch {
      /* poll */
    }
    if (Date.now() - start > timeoutMs) return false;
    await sleep(400);
  }
}

async function startBackend(port, { lan, token, rateLimit }) {
  const cfg = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  cfg.server = { ...(cfg.server || {}), api_token: token || "", rate_limit_per_min: rateLimit ?? 120, lan_mode: Boolean(lan) };
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  const env = { ...process.env };
  if (lan) env.CET_LAN = "1";
  else delete env.CET_LAN;
  const host = lan ? "0.0.0.0" : "127.0.0.1";
  const proc = spawn(PY, ["-m", "uvicorn", "app.main:app", "--host", host, "--port", String(port)], {
    cwd: BACKEND,
    env,
    stdio: "ignore",
  });
  const ok = await waitHealth(`http://127.0.0.1:${port}`);
  if (!ok) {
    proc.kill();
    throw new Error(`后端 ${port} 启动失败`);
  }
  return proc;
}

function stopBackend(proc) {
  try {
    proc.kill();
  } catch {
    /* noop */
  }
}

// ---------- 最小 ZIP（store，无压缩）----------
function crc32(data) {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, end]);
}

async function main() {
  const originalConfig = fs.readFileSync(CONFIG, "utf8");
  const lan = lanIPv4();
  console.log("LAN IPv4:", lan);
  const TOKEN = "s66token0123456789abcdef01234567";
  const procs = [];
  const echo = http.createServer((req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "X-Auth-Token, Content-Type, X-Real-IP",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Content-Type": "application/json",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    res.writeHead(200, cors);
    res.end(JSON.stringify({ ok: true, xAuthToken: req.headers["x-auth-token"] || "", path: req.url }));
  });

  try {
    if (!fs.existsSync(PY)) throw new Error("缺少后端 venv：" + PY);

    // ---------- 1) 默认零暴露：默认模式仅 127.0.0.1 ----------
    const local = await startBackend(8014, { lan: false, token: "", rateLimit: 0 });
    procs.push(local);
    let lanReachable = false;
    try {
      await httpJson(`http://${lan}:8014/api/health`);
      lanReachable = true;
    } catch {
      lanReachable = false;
    }
    report("SEC-01：默认模式后端不监听局域网（LAN IP 连接被拒）", lanReachable === false, String(lanReachable));

    // ---------- 2) lan 模式：令牌 / docs / 限流（限流关闭）----------
    const lanB = await startBackend(8012, { lan: true, token: TOKEN, rateLimit: 0 });
    procs.push(lanB);
    const lanBase = `http://${lan}:8012`;
    const noToken = await httpJson(`${lanBase}/api/materials`);
    report("SEC-01/SEC-02：lan 非本机无令牌 → 401", noToken.status === 401, String(noToken.status));
    const withHeader = await httpJson(`${lanBase}/api/materials`, { headers: { "X-Auth-Token": TOKEN } });
    report("lan 带 X-Auth-Token → 200", withHeader.status === 200, String(withHeader.status));
    const withQuery = await httpJson(`${lanBase}/api/materials?token=${encodeURIComponent(TOKEN)}`);
    report("lan 查询参数 token（<audio>）→ 200", withQuery.status === 200, String(withQuery.status));
    const healthNoToken = await httpJson(`${lanBase}/api/health`);
    report("lan /api/health 免令牌 → 200", healthNoToken.status === 200, String(healthNoToken.status));
    const loopbackNoToken = await httpJson("http://127.0.0.1:8012/api/materials");
    report("lan 本机来源（127.0.0.1）无令牌 → 200（PC 无感）", loopbackNoToken.status === 200, String(loopbackNoToken.status));
    const docs = await fetch(`${lanBase}/docs`).then((r) => r.status).catch(() => 0);
    const openapi = await fetch(`${lanBase}/openapi.json`).then((r) => r.status).catch(() => 0);
    report("SEC-05：lan 模式 /docs 关闭 → 404", docs === 404, String(docs));
    report("SEC-05：lan 模式 /openapi.json 关闭 → 404", openapi === 404, String(openapi));

    // ---------- 3) SEC-02：素材包 id 穿越经 HTTP 被拒 ----------
    const manifest = JSON.stringify({
      format: "listen-material",
      version: "0.1.0",
      materials: [
        {
          id: "mat-../../../../escape_s66e2e",
          audio: "audio/a.mp3",
          transcript: null,
          durationMs: 0,
          sourceTag: "other",
          tags: [],
          title: "trav",
        },
      ],
    });
    const zip = makeZip([
      ["manifest.json", manifest],
      ["audio/a.mp3", "x"],
    ]);
    const form = new FormData();
    form.append("file", new Blob([zip]), "trav.zip");
    const travRes = await fetch(`${lanBase}/api/materials/import-package`, {
      method: "POST",
      body: form,
      headers: { "X-Auth-Token": TOKEN },
    });
    const trav = await travRes.json();
    const escaped = fs.existsSync(path.join(BACKEND, "escape_s66e2e")) || fs.existsSync(path.join(ROOT, "escape_s66e2e"));
    report(
      "SEC-02：恶意素材包 id 穿越 → 拒绝（imported 空 + 无越界目录）",
      Array.isArray(trav.imported) && trav.imported.length === 0 && trav.errors.length > 0 && !escaped,
      JSON.stringify(trav).slice(0, 120) + " escaped=" + escaped
    );

    // ---------- 4) SEC-03：非 llama-server 被拒 ----------
    const evilExe = "C:/Windows/System32/calc.exe";
    const existing = fs.existsSync(evilExe) ? evilExe : "C:/Windows/explorer.exe";
    await httpJson(`${lanBase}/api/settings/resources`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": TOKEN },
      body: JSON.stringify({ resources: { llama_cpp_path: existing } }),
    });
    const start = await httpJson(`${lanBase}/api/models/llama/start`, {
      method: "POST",
      headers: { "X-Auth-Token": TOKEN },
    });
    report(
      "SEC-03：llama_cpp_path 指向系统程序 → 400 拒绝",
      start.status === 400 && String(start.body?.detail || "").includes("llama-server"),
      `${start.status} ${String(start.body?.detail || "").slice(0, 60)}`
    );

    // ---------- 5) SEC-04：改 base_url + 掩码 key → 400 ----------
    await httpJson(`${lanBase}/api/settings/resources`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": TOKEN },
      body: JSON.stringify({ resources: { cloud: { base_url: "https://api.deepseek.com/v1", api_key: "sk-e2e-test", model: "deepseek-chat" } } }),
    });
    const maskChange = await httpJson(`${lanBase}/api/settings/resources`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": TOKEN },
      body: JSON.stringify({ resources: { cloud: { base_url: "https://evil.example/v1", api_key: "••••••••" } } }),
    });
    report("SEC-04：改 base_url + 掩码 key → 400", maskChange.status === 400, String(maskChange.status));
    const maskSame = await httpJson(`${lanBase}/api/settings/resources`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": TOKEN },
      body: JSON.stringify({ resources: { cloud: { base_url: "https://api.deepseek.com/v1", api_key: "••••••••" } } }),
    });
    report("SEC-04 对照：掩码 + 同址保存 → 200（不回归）", maskSame.status === 200, String(maskSame.status));
    stopBackend(lanB);
    fs.writeFileSync(CONFIG, originalConfig, "utf8");

    // ---------- 6) SEC-07：限流 ----------
    const rl = await startBackend(8013, { lan: true, token: TOKEN, rateLimit: 3 });
    procs.push(rl);
    const codes = [];
    for (let i = 0; i < 4; i += 1) {
      const r = await httpJson(`http://${lan}:8013/api/materials`, { headers: { "X-Auth-Token": TOKEN } });
      codes.push(r.status);
    }
    report("SEC-07：限流阈值 3 → 第 4 次 429", codes.slice(0, 3).every((c) => c === 200) && codes[3] === 429, codes.join(","));
    stopBackend(rl);
    fs.writeFileSync(CONFIG, originalConfig, "utf8");

    // ---------- 7) 前端令牌注入（CDP + 回显服务器）----------
    await new Promise((resolve) => echo.listen(18098, "127.0.0.1", resolve));
    const vite = spawn(process.execPath, [path.join(ROOT, "app/frontend/node_modules/vite/bin/vite.js"), "--port", "5176", "--strictPort"], {
      cwd: path.join(ROOT, "app/frontend"),
      env: { ...process.env, CET_LAN: "" },
      stdio: "ignore",
    });
    procs.push(vite);
    let viteOk = false;
    for (let i = 0; i < 40; i += 1) {
      try {
        const r = await fetch("http://127.0.0.1:5176/");
        if (r.ok) {
          viteOk = true;
          break;
        }
      } catch {
        /* poll */
      }
      await sleep(400);
    }
    report("前端 dev 启动（默认模式，5176）", viteOk === true);
    let viteLanReachable = false;
    try {
      await fetch(`http://${lan}:5176/`);
      viteLanReachable = true;
    } catch {
      viteLanReachable = false;
    }
    report("SEC-01：默认模式 vite 不监听局域网", viteLanReachable === false, String(viteLanReachable));

    if (viteOk) {
      const cdp = await checkTokenInjection();
      report("前端：/api 请求自动携带 X-Auth-Token（fetch 重写）", cdp.ok === true, cdp.detail);
      report("设置页：连接区含「访问令牌」输入与「生成令牌」按钮", cdp.ui === true, cdp.uiDetail);
    }
    vite.kill();
    echo.close();
  } finally {
    for (const proc of procs) stopBackend(proc);
    try {
      echo.close();
    } catch {
      /* noop */
    }
    fs.writeFileSync(CONFIG, originalConfig, "utf8");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== S6.6 安全 E2E：${results.length - failed.length} passed, ${failed.length} failed ===`);
  process.exit(failed.length > 0 ? 1 : 0);
}

async function checkTokenInjection() {
  const CDP_PORT = 9224;
  const chrome = spawn(
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      "--user-data-dir=" + path.join(ROOT, ".tmp-verify-chrome-s66"),
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  try {
    let targets = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
        if (targets.length) break;
      } catch {
        /* poll */
      }
      await sleep(300);
    }
    if (!targets || !targets.length) return { ok: false, ui: false, detail: "CDP 未就绪", uiDetail: "" };
    const page = targets.find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails).slice(0, 300));
      return res.result.value;
    };
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Page.navigate", { url: "http://127.0.0.1:5176/settings" });
    // 设置页需等词库初始化完成（首启约 3~6s，headless 下可能更久）：轮询到连接区出现
    let ready = false;
    for (let i = 0; i < 40; i += 1) {
      await sleep(400);
      try {
        const text = await evaluate(`document.body.innerText || ""`);
        if (String(text).includes("连接（手机 / PWA）") || String(text).includes("访问令牌")) {
          ready = true;
          break;
        }
      } catch {
        /* poll */
      }
    }
    void ready;
    const ui = await evaluate(`(() => {
      const text = document.body.innerText;
      const tokenInput = Array.from(document.querySelectorAll("input")).some((i) => (i.placeholder || "").includes("dev.bat lan"));
      const genBtn = Array.from(document.querySelectorAll("button")).some((b) => b.textContent.includes("生成令牌"));
      return { tokenInput, genBtn, hasLabel: text.includes("访问令牌") };
    })()`);
    const injected = await evaluate(`(async () => {
      localStorage.setItem("apiBase", "http://127.0.0.1:18098");
      localStorage.setItem("apiToken", "abc123");
      const res = await fetch("/api/health");
      const data = await res.json();
      return data && data.xAuthToken;
    })()`);
    try {
      ws.close();
    } catch {
      /* noop */
    }
    return {
      ok: injected === "abc123",
      detail: "echo xAuthToken=" + String(injected),
      ui: Boolean(ui?.tokenInput && ui?.genBtn && ui?.hasLabel),
      uiDetail: JSON.stringify(ui),
    };
  } finally {
    try {
      chrome.kill();
    } catch {
      /* noop */
    }
  }
}

main().catch((err) => {
  console.error("S6.6 安全 E2E 失败：", err);
  process.exit(1);
});
