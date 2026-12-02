# Chinese-English Talker · 四六级/考研英语一体化学习应用

> 阶段：S0 底座 → S1 单词 → S2 听力 → S1.5 三环节（错题本）→ S3 对话文字 → S4 语音对话 → S5 打通与同步 → S6 安卓封装 → S6.5 手机端修复 → **S6.6 安全加固** · 应用版本 **0.7.1** · 契约 **V0.2.0**（未变）
> 本文件是**仓库门户（唯一摘要源）**：安装与运行的完整步骤见 `release-version/<版本>/02-安装与运行.md`；开发/自测/FAQ 见 `app/docs/README.md`；阶段记录见 `WorkLog/`。

## 1. 这是什么

本地优先（local-first）的英语学习工具：**背单词（FSRS + 三环节听写/中译英）+ 精听/听写（音文同步）+ 双语对话/纠错 + 语音（ASR/TTS）+ 手机 App（离线背单词、手机独立下载听力素材）**，数据只存在你自己的电脑/手机上。

- 技术栈：React 18 + Vite + TypeScript + Tailwind + Dexie/ts-fsrs + PWA；FastAPI + SQLite + faster-whisper（ASR）+ edge-tts；Capacitor 9（Android）
- 目录：`app/frontend`（前端）、`app/backend`（后端）、`app/shared`（契约/词库）、`release-version/`（对外发布包与安装说明）、`WorkLog/`（阶段/测评/变更记录）

## 2. 快速开始（PC 本机）

```bat
:: 首次准备（前端依赖 / 后端 venv / 词库静态包）
cd app\frontend && npm install --ignore-scripts
cd app\backend && python -m venv .venv && .\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe ..\scripts\build-dicts.py

:: 启动（后端 :8000 + 前端 :5173，默认只监听本机）
app\scripts\dev.bat
:: 停止
app\scripts\stop.bat
```

浏览器打开 <http://127.0.0.1:5173>；健康检查 <http://127.0.0.1:8000/api/health>（应返回 `version: 0.7.1`）。

## 3. 手机访问 / 手机 App（S6.6 起需显式开启 + 令牌）

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| 仅本机使用（默认） | `app\scripts\dev.bat` | 前端/后端都只绑 `127.0.0.1`，**局域网其他设备不可访问** |
| 手机浏览器访问 | `app\scripts\dev.bat lan` | 前端监听 `0.0.0.0:5173`，控制台打印**访问令牌**与局域网地址 |
| 手机 App（APK）连 PC | `app\scripts\dev.bat lan` | PC 后端监听 `0.0.0.0:8000`；App 设置→**连接** 填 `http://<PC-IP>:8000` + 令牌 |

- 令牌：`dev.bat lan` 首次启动会自动生成 32 位令牌（写入 `backend/config.json` 的 `server.api_token`）并在控制台打印；**丢失可在 App/设置页「生成令牌」重新生成**（旧令牌立即失效）。PC 本机访问不需要令牌。
- 手机端不连 PC 也能用：背单词 + **手机独立下载听力素材**（直连 Internet Archive）→ 本地素材库 → 离线精听/听写（导入 `.srt/.json` 字幕后可逐句精听与听写）。

## 4. 安全与网络暴露（S6.6 · T11 修复说明）

T11 全面测评发现「局域网默认可访问 + API 无认证 + 素材包路径穿越 + 任意可执行路径 + Key 可被改地址外发」等问题，S6.6 已逐项修复：

| 项 | 修复 |
| --- | --- |
| SEC-01 局域网无认证暴露 | 默认只绑本机；`dev.bat lan` 才开放；开放后非本机请求必须携带令牌（`X-Auth-Token`） |
| SEC-02 素材包路径穿越 | 素材 id 白名单 `mat-<8hex>` + 路径包含校验（越界即拒） |
| SEC-03 任意可执行文件启动 | 只允许 `llama-server(.exe)`；lan 模式限制在允许目录 |
| SEC-04 API Key 外发 | 修改云端 `base_url` 时必须重新输入 API Key（否则 400） |
| SEC-05/06 文档与域名暴露 | lan 模式关闭 `/docs`、`/openapi.json`；Host 白名单（非 `true`） |
| SEC-07 滥用/配额 | per-IP 限流（默认 120 次/分钟，超限 429） |
| APK 加固 | `allowBackup=false`（adb backup 不能带走学习数据/本地素材） |

**隐私数据流（请知悉）**：使用云端 LLM 时对话内容会发送到你配置的服务商（DeepSeek/OpenAI 等）；TTS 播报文本会发送到微软 edge-tts；手机下载素材时会把 IP 暴露给 Internet Archive。全部在本机发起、可断网使用核心功能（离线精听/听写/背单词）。`backend/config.json` 中的 API Key 为明文存储（已被 `.gitignore` 排除），导出/分享该文件时请注意。

**尚需注意**：APK 仍为 debug 签名（正式对外分发前需换 release 签名）；手机端走明文 HTTP（局域网内使用，公网部署需自行加 TLS）。

## 5. 功能一览

| 模块 | 入口 | 说明 |
| --- | --- | --- |
| 单词 | `/words` | 词书、三环节学习/复习（①看词翻译 → ②听写 → ③中译英）、错题本、统计、收藏夹、生词本、导出/导入 |
| 听力 | `/listening` | 素材库（PC 素材 + 手机本地素材）、导入音频/素材包、异步转写、精听、听写、片段库、下载页（PC 多源 / 手机直连） |
| 对话 | `/chat` | 6 场景 + 翻译练习；SSE 流式、纠错、译文、语音录音与播报（PC） |
| 设置 | `/settings` | 外观 / 学习 / 对话语音 / 模型（PC）/ 数据（导出导入、持久化、备份提醒）/ 连接（PC 地址 + 访问令牌） |

## 6. 版本与验收

- 应用版本 **0.7.1**：`backend/app/main.py`、`backend/app/__init__.py`、`backend/app/config.py`、`shared/contracts/version.json`、`frontend/package.json`、`frontend/src/lib/export-import.ts`、Android `versionName 0.7.1 / versionCode 4`
- 契约 **V0.2.0**（字段权威：`app/shared/contracts/contract.md`）
- 阶段记录：`WorkLog/Logs/<Sx>/`；测评报告：`WorkLog/测评结果/`；发布包：`release-version/`
- 构建/自测：`cd app\frontend && npm run typecheck && npx vitest run && npm run build`；后端 `compileall` + `tests/test_s0_checks.py`、`tests/test_s6_6_security.py`、`tests/verify_s2|s3|s4_api.py`
