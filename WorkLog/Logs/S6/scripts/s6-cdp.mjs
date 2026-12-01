/** S6 E2E：CDP 无头 Chrome 验证（连接区/API 重写/导出文件名/移动端 TabBar 与 chat 重定向/PWA 产物）。 */
const CDP_PORT = 9223;
const BASE = "http://127.0.0.1:5173";
const fs = await import("node:fs");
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
    } catch (e) { /* poll */ }
    if (Date.now() - start > timeoutMs) throw new Error("timeout: " + label);
    await sleep(300);
  }
}
const results = [];
function report(name, ok, extra = "") {
  results.push({ name, ok, extra });
  console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : ""));
}
async function clickText(pattern, scope = "button") {
  return evaluate(`(() => {
    const el = Array.from(document.querySelectorAll("${scope}")).find(e => e.textContent.includes(${JSON.stringify(pattern)}));
    if (!el) return false;
    el.click();
    return true;
  })()`, false);
}
async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const page = targets.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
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
  await send("DOM.enable");
  const errors = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.text || "exception");
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push("console.error");
  });

  // A. 设置→连接区（PC）
  await send("Page.navigate", { url: `${BASE}/settings` });
  await sleep(2500);
  report("设置页显示「连接（手机 / PWA）」区", Boolean(await evaluate(`document.body.innerText.includes("连接（手机 / PWA）")`)));
  // 填入 PC 地址并测试连接
  await evaluate(`(() => {
    const input = Array.from(document.querySelectorAll("input")).find(i => (i.placeholder || "").includes("192.168"));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(input, "http://127.0.0.1:8000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`, false);
  await clickText("测试连接", "button");
  const connOk = await waitFor(
    () => evaluate(`document.body.innerText.match(/已连接：PC 后端 v[0-9.]+/) ? "ok" : ""`),
    15000,
    "测试连接"
  );
  report("测试连接成功（PC 后端 v0.6.0）", Boolean(connOk), String(connOk).slice(0, 80));
  await evaluate(`(() => {\n    const sections = Array.from(document.querySelectorAll("section"));\n    const sec = sections.find(s => s.innerText.includes("连接（手机 / PWA）"));\n    if (!sec) return false;\n    const btn = Array.from(sec.querySelectorAll("button")).find(b => b.textContent.trim() === "保存");\n    if (!btn) return false;\n    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));\n    return true;\n  })()`, false);
  const stored = await waitFor(() => evaluate(`localStorage.getItem("apiBase") || ""`), 5000, "apiBase 保存");
  report("保存 PC 地址到 localStorage", String(stored) === "http://127.0.0.1:8000", String(stored));
  const rewritten = await evaluate(`fetch("/api/health").then(r => r.json()).then(d => d.ok === true && d.version === "0.6.0")`);
  report("fetch 重写：/api/health 走配置地址", rewritten === true);

  // B. 导出文件名回归
  await evaluate(`(() => { window.__dl = []; if (!window.__dlPatched) { const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); orig.call(this); }; window.__dlPatched = true; } })()`, false);
  await clickText("导出复习数据", "button");
  const exportName = await waitFor(() => evaluate(`window.__dl && window.__dl.length ? window.__dl[0] : ""`), 8000, "导出文件名");
  report("导出文件名 learning-export-YYYY-MM-DD.json", /^learning-export-\d{4}-\d{2}-\d{2}\.json$/.test(String(exportName)), String(exportName));

  // C. 移动端（375px）：TabBar 三项、/chat 重定向
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await sleep(400);
  await send("Page.navigate", { url: `${BASE}/words` });
  await sleep(2500);
  const tabText = await evaluate(`Array.from(document.querySelector("nav.fixed").querySelectorAll("a")).map(a => a.textContent.trim()).join(",")`);
  report("移动端 TabBar 三项（单词/听力/设置）", tabText.includes("单词") && tabText.includes("听力") && tabText.includes("设置") && !tabText.includes("对话"), tabText);
  await send("Page.navigate", { url: `${BASE}/chat/daily` });
  await sleep(2500);
  const path = await evaluate(`location.pathname`);
  report("移动端访问 /chat 重定向到 /words", path === "/words", String(path));
  await send("Emulation.clearDeviceMetricsOverride");

  // D. PWA 产物
  const hasManifest = fs.existsSync("D:/software-develop/Chinese-English_talker/app/frontend/dist/manifest.webmanifest");
  const hasSW = fs.existsSync("D:/software-develop/Chinese-English_talker/app/frontend/dist/sw.js");
  const swText = hasSW ? fs.readFileSync("D:/software-develop/Chinese-English_talker/app/frontend/dist/sw.js", "utf8") : "";
  const precacheMatch = hasSW && swText.includes("workbox") && swText.includes("precache");
  report("PWA 产物含 manifest.webmanifest", hasManifest);
  report("PWA 产物含 sw.js（Workbox）", hasSW && precacheMatch);

  // E. Capacitor 工程与配置
  const capCfg = fs.existsSync("D:/software-develop/Chinese-English_talker/app/frontend/capacitor.config.ts");
  const manifest = fs.existsSync("D:/software-develop/Chinese-English_talker/app/frontend/android/app/src/main/AndroidManifest.xml");
  const cleartext = manifest
    ? fs.readFileSync("D:/software-develop/Chinese-English_talker/app/frontend/android/app/src/main/AndroidManifest.xml", "utf8").includes("usesCleartextTraffic")
    : false;
  const assetsCopied = fs.existsSync("D:/software-develop/Chinese-English_talker/app/frontend/android/app/src/main/assets/public/index.html");
  report("Capacitor 配置存在", capCfg);
  report("Android 工程已生成（Manifest + cleartext 放行）", manifest && cleartext);
  report("cap sync：Web 产物已复制到 android assets", assetsCopied);

  report("浏览器无 JS 异常", errors.length === 0, errors.slice(0, 3).join(" | "));
  const failed = results.filter((r) => !r.ok);
  console.log("\n=== S6 E2E：" + (results.length - failed.length) + " passed, " + failed.length + " failed ===");
  return failed.length === 0 ? 0 : 1;
}
main().then((code) => process.exit(code)).catch((err) => { console.error("E2E ERROR:", err.message); process.exit(2); });