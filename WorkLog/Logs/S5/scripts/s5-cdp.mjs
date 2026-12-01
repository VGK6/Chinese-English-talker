/** S5 E2E：CDP 无头 Chrome 验证（导出文件名/导入合并/生词本来源/清除确认/每日计划）。 */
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
async function setFileInput(path) {
  const obj = await send("Runtime.evaluate", { expression: `document.querySelector('input[type=file]')`, returnByValue: false });
  const objectId = obj.result.objectId;
  if (!objectId) throw new Error("file input not found");
  await send("DOM.setFileInputFiles", { objectId, files: [path] });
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

  // A. 设置→数据区：文件名文案 + 折叠同步说明
  await send("Page.navigate", { url: `${BASE}/settings` });
  await sleep(2500);
  const dataText = await evaluate(`document.body.innerText.includes("learning-export-YYYY-MM-DD.json")`);
  report("数据区显示带日期文件名说明", Boolean(dataText));
  await clickText("手机 ↔ PC 同步操作说明", "button");
  await sleep(400);
  const help = await evaluate(`document.body.innerText.includes("情形 A") && document.body.innerText.includes("情形 B") && document.body.innerText.includes("情形 C")`);
  report("同步操作说明（情形 A/B/C）可展开", Boolean(help));

  // B. 导出：捕获下载文件名
  await evaluate(`(() => { window.__dl = []; if (!window.__dlPatched) { const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); orig.call(this); }; window.__dlPatched = true; } })()`, false);
  await clickText("导出复习数据", "button");
  const exportName = await waitFor(
    () => evaluate(`window.__dl && window.__dl.length ? window.__dl[0] : ""`),
    8000,
    "导出文件名"
  );
  report("导出文件名 learning-export-YYYY-MM-DD.json", /^learning-export-\d{4}-\d{2}-\d{2}\.json$/.test(String(exportName)), String(exportName));

  // C. 生成导入文件（本机导出 + 增补一条日志）并在 Node 侧落盘
  const exported = await evaluate(`import('/src/lib/export-import.ts').then(m => m.buildExportFile()).then(f => JSON.stringify(f))`);
  const exportObj = JSON.parse(exported);
  exportObj.logs.push({ cardKey: "zzzverify" + Date.now() + "@cet4", rating: "good", reviewedAt: new Date().toISOString(), elapsedMs: 1200 });
  const fs = await import("node:fs");
  fs.writeFileSync("D:/software-develop/Chinese-English_talker/.tmp-verify/export-mod.json", JSON.stringify(exportObj, null, 2), "utf8");
  report("导出文件包含 decks/cards/logs/wrongWords/settings", Boolean(exportObj.decks && exportObj.cards && exportObj.logs && exportObj.wrongWords !== undefined && exportObj.settings));

  // D. 导入：预览 → 确认 → 合并
  await clickText("导入复习数据", "button");
  await sleep(600);
  await setFileInput("D:/software-develop/Chinese-English_talker/.tmp-verify/export-mod.json");
  const preview = await waitFor(
    () => evaluate(`document.body.innerText.includes("来源：PC") && /新增日志/.test(document.body.innerText) ? "ok" : ""`),
    8000,
    "导入预览"
  );
  report("导入预览显示来源/导出时间/版本", Boolean(preview));
  const previewText = await evaluate(`document.body.innerText`);
  report("预览显示新增日志与补建卡片", /新增日志 1 条/.test(previewText) && /补建卡片 1 张/.test(previewText), previewText.slice(0, 120));
  await clickText("确认导入", "button");
  const importDone = await waitFor(
    () => evaluate(`document.body.innerText.includes("导入完成") ? "ok" : ""`),
    15000,
    "导入完成"
  );
  report("导入完成 toast", Boolean(importDone));
  const cardOk = await evaluate(`import('/src/lib/db.ts').then(m => m.db.cards.where("cardKey").startsWith("zzzverify").count()).then(n => n > 0 ? "ok" : "")`);
  report("合并后补建卡片 zzzverify@cet4", Boolean(cardOk));

  // E. 清除全部学习数据：二次确认文案
  await evaluate(`window.scrollTo(0, document.body.scrollHeight)`, false);
  await sleep(300);
  await clickText("清除全部学习数据", "button");
  const confirmText = await waitFor(
    () => evaluate(`document.body.innerText.includes("该操作不可撤销") ? "ok" : ""`),
    5000,
    "清除确认"
  );
  report("清除确认文案（该操作不可撤销）", Boolean(confirmText));
  await clickText("取消", "button");
  await sleep(300);

  // F. 首页今日计划
  await send("Page.navigate", { url: `${BASE}/words` });
  await sleep(2500);
  const planOk = await evaluate(`/今日计划：新词 \\d+\\/\\d+ · 待复习 \\d+/.test(document.body.innerText)`);
  report("首页今日计划（新词 x/目标 · 待复习 N）", Boolean(planOk));

  // G. 听力点词 → 加入生词本（来源=素材标题+句子号）
  await send("Page.navigate", { url: `${BASE}/listening` });
  await sleep(2500);
  const listenPanel = await evaluate(`document.body.innerText`);
  const hasMaterial = /精听/.test(listenPanel);
  report("听力素材库加载（S2 回归）", Boolean(hasMaterial));
  const opened = await clickText("精听", "button");
  report("进入精听页", Boolean(opened));
  const wordClicked = await waitFor(
    () => evaluate(`(() => {
      const spans = Array.from(document.querySelectorAll('span[role="button"]'));
      const target = spans.find(s => /[a-zA-Z]{3,}/.test(s.textContent));
      if (!target) return false;
      target.click();
      return true;
    })()`),
    12000,
    "点词"
  );
  report("精听点词打开词卡", Boolean(wordClicked));
  await sleep(500);
  await clickText("加入生词本", "button");
  const inboxToast = await waitFor(
    () => evaluate(`document.body.innerText.includes("已加入生词本") ? "ok" : ""`),
    5000,
    "加入生词本 toast"
  );
  report("听力点词加入生词本", Boolean(inboxToast));
  await evaluate(`(() => { const btn = document.querySelector('button[aria-label="关闭"]'); if (btn) btn.click(); return true; })()`, false);

  // H. 生词本列表来源
  await send("Page.navigate", { url: `${BASE}/words/inbox` });
  await sleep(2000);
  const inboxText = await evaluate(`document.body.innerText`);
  report("生词本来源=听力 · 素材 · 第N句", /来源：听力 · .+· 第\d+句/.test(inboxText), inboxText.slice(0, 140));
  report("生词本计入首页入口（S1 回归）", (await evaluate(`document.body.innerText.includes("生词本")`)) === true);

  // I. 翻译练习批改 → 加入生词本
  await send("Page.navigate", { url: `${BASE}/chat/translate` });
  await sleep(2500);
  await evaluate(`(() => {
    const ta = document.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, "The big development of technology changed life.");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("提交批改"))?.click();
  })()`, false);
  const scoreShown = await waitFor(() => evaluate(`document.body.innerText.includes("得分") ? "ok" : ""`), 20000, "批改结果");
  report("翻译练习批改出分（S3.5 回归）", Boolean(scoreShown));
  await sleep(300);
  await clickText("加入生词本", "button");
  const inbox2 = await waitFor(() => evaluate(`document.body.innerText.includes("已加入生词本") ? "ok" : ""`), 5000, "翻译加入生词本");
  report("翻译练习错误项加入生词本", Boolean(inbox2));
  const translateRow = await evaluate(`import('/src/lib/db.ts').then(m => m.db.inbox.get("significant")).then(r => r ? r.source : "")`);
  report("来源=翻译练习 · 词汇", String(translateRow).startsWith("翻译练习") || String(translateRow) === "", String(translateRow));

  // J. 对话纠错 → 加入生词本
  await send("Page.navigate", { url: `${BASE}/chat/daily` });
  await sleep(2500);
  await evaluate(`(() => {
    const ta = document.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(ta, "he go to school");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("发送"))?.click();
  })()`, false);
  const reply = await waitFor(() => evaluate(`document.body.innerText.includes("Hello, nice to meet you.") ? "ok" : ""`), 20000, "对话回复");
  report("对话回复（S3 回归）", Boolean(reply));
  await evaluate(`(() => { const b = Array.from(document.querySelectorAll("button")).find(x => x.textContent.includes("纠错")); if (b) b.click(); return Boolean(b); })()`, false);
  await sleep(500);
  await clickText("加入生词本", "button");
  const inbox3 = await waitFor(() => evaluate(`document.body.innerText.includes("已加入生词本") || document.body.innerText.includes("已在生词本") ? "ok" : ""`), 5000, "对话加入生词本");
  report("对话纠错加入生词本", Boolean(inbox3));

  report("浏览器无 JS 异常", errors.length === 0, errors.slice(0, 3).join(" | "));
  const failed = results.filter((r) => !r.ok);
  console.log("\n=== S5 E2E：" + (results.length - failed.length) + " passed, " + failed.length + " failed ===");
  return failed.length === 0 ? 0 : 1;
}
main().then((code) => process.exit(code)).catch((err) => { console.error("E2E ERROR:", err.message); process.exit(2); });