# Chinese-English Talker · 使用说明（S5 · 单词 + 听力 + 对话 + 语音 + 同步）

> 阶段：S0 底座 → S1 单词 → S2 听力 → S1.5 三环节（错题本）→ S3 对话文字 → S4 语音对话 → S5 打通与同步 → S6 安卓封装 → S6.5 手机端修复 → **S6.6 安全加固** · 应用版本 **0.7.2** · 契约 V0.2.0
> 本文件说明环境准备、启动/停止、功能入口、自测清单与常见问题。完整阶段记录见 `WorkLog/Logs/`。
> 说明：**安装/运行的完整步骤以 `release-version/<版本>/02-安装与运行.md` 为唯一权威源**（本文件只保留开发视角的速查与自测，避免多处漂移）。

## 1. 目录结构

```
app/
├─ frontend/                 # Vite + React18 + TS(strict) + Tailwind + Router + PWA + Dexie/ts-fsrs
│  ├─ src/                   # lib（数据层/听力 API/播放器/判定）、components、pages、layout
│  ├─ public/dicts/          # 词库静态包（5,746 词，PWA 预缓存）
│  └─ vite.config.ts         # /api 代理 → 127.0.0.1:8000；PWA（dev 关/build 开）
├─ backend/                  # FastAPI（S2：转写/对齐/切割/搜索/下载/素材/翻译）
│  ├─ app/                   # main / config / logging / db / schema / services / routers
│  ├─ library/               # 素材/片段/转写/下载（用户数据，不入 git）
│  └─ .venv/                 # Python 3.11.9 venv（不入库；含 faster-whisper/imageio-ffmpeg）
├─ shared/contracts/         # 共享契约 V0.1.0（contract/types/models/version）
├─ shared/data/              # 词库源数据（Qwerty 词库）；ecdict/ 为用户下载数据（gitignore）
├─ scripts/                  # dev/stop.bat、build-dicts.py、migrate-old-library.py、gen-icons.py
└─ docs/                     # 本文件
```

## 2. 环境要求（用户准备清单，F 直接使用）

| 项 | 要求 | 说明 |
| --- | --- | --- |
| Node.js | ≥18（本机 v24.18.0） | `node -v` 自查 |
| Python | 3.11.x（本机 3.11.9） | 后端 + 数据管线 |
| ffmpeg | 无需单独安装 | 默认用 venv 内 `imageio-ffmpeg` 自带二进制（零 out-resources 依赖）；可在 `backend/config.json` 的 `ffmpeg.path` 指定 |
| faster-whisper 模型 | small（必需）/ medium（可选） | 默认路径 `D:\lm_mutiple_sessitive\asr\faster-whisper-small`（`backend/config.json` → `asr.models` 可改） |
| GPU（可选） | CUDA 12.8+ 运行时 + cuDNN 9 | 当前机器 CUDA 13.4.3 与 ctranslate2 4.8.5（CUDA 12 构建）不兼容 → 一期 CPU 兜底；装好 CUDA 12 运行时后 GPU 自动启用（设置项可强制 CPU） |
| 磁盘 | ≥2GB | venv + 模型 + 素材 |

## 3. 首次准备（仅一次）

```bat
:: 前端依赖
cd app\frontend
npm install --ignore-scripts

:: 后端依赖（Python 3.11 venv）
cd app\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple

:: 词库静态包（源数据在 shared/data/dicts）
.\.venv\Scripts\python.exe ..\scripts\build-dicts.py

:: （可选）一次性迁移旧素材（out-resources/English 的音频/片段/转写 → backend/library）
.\.venv\Scripts\python.exe ..\scripts\migrate-old-library.py
```

> 说明：`--ignore-scripts` 规避受限环境安装脚本；`imageio-ffmpeg` 在 venv 内自带 ffmpeg，**项目运行不依赖 `out-resources/`**（该目录可在交付后删除）。

## 4. 启动 / 停止

| 操作 | 命令 | 说明 |
| --- | --- | --- |
| 一键启动（仅本机） | `app\scripts\dev.bat` | 后端 :8000、前端 :5173 **都只绑 127.0.0.1**（S6.6：局域网不可访问）；PID 写入 `app\scripts\pids\` |
| 一键启动（局域网+令牌） | `app\scripts\dev.bat lan` | 前端/后端监听 `0.0.0.0`，控制台打印**访问令牌**与局域网地址；非本机请求必须带令牌 |
| 一键停止 | `app\scripts\stop.bat` | 按 PID 树结束 + 端口兜底清理 |

访问：<http://127.0.0.1:5173>（接口：<http://127.0.0.1:8000/api/health>，应返回 `version: 0.7.1`）

> 首次安装、模型/ASR 目录、防火墙、APK 签名等完整步骤见 `release-version/<版本>/02-安装与运行.md`（唯一权威源）。

## 4.1 手机访问（S6.6：需显式 `lan` + 访问令牌）

1. 手机与电脑连接**同一个 Wi-Fi 或热点**；
2. PC 运行 `app\scripts\dev.bat lan` → 控制台打印局域网访问地址（含网卡名）与**访问令牌**（32 位十六进制）；
   优先选择 **WLAN / 热点** 网卡的地址（虚拟网卡如 VMware/VPN 通常不可用）；
3. Windows 防火墙需放行 Node.js（入站 5173）与 Python（入站 8000）；
4. 手机浏览器打开 `http://<电脑局域网IP>:5173`：页面内 `/api` 请求需要令牌 → 在 **设置→连接** 填「访问令牌」（PC 本机不需要）；
5. 手机 App（APK）：设置→连接 填 `http://<PC-IP>:8000` + 访问令牌 → [测试连接] → [保存]；
6. 说明：局域网 http 页面**无法安装 PWA**（安全上下文限制），真机安装体验以 APK 为准；转写/编辑/译文/删除/片段库/对话等 PC 专属操作在手机端隐藏或提示；**手机端可自己下载素材并离线精听/听写**（不需要连 PC，见 §10）。

## 5. 功能入口（当前阶段）

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 单词（S1/S1.5） | `/words` | 词书选择、三环节学习/复习（①看词翻译 → ②单词听写 → ③中译英，3:4:3 加权；②③ 输错或点「忘记」记 0 分并入错题本）、错题本、统计、收藏夹、生词本、导入导出；**待复习=到期卡+昨日新卡**（S5） |
| 生词本 | `/words/inbox` | 词卡详情/听力点词（素材标题+第N句）/对话纠错/翻译批改收集；来源展示；[转入词书]（自定义词书）、[移出]、清空 |
| 错题本 | `/words/wrongbook` | 听写/中译英答错的词（下一次复习必现，之后每轮随机抽最多 5 个）；[发音][移出] |
| 听力（S2） | `/listening` | 素材库：导入音频/素材包、搜索筛选、转写（异步进度）、精听/听写入口 |
| 精听 | `/listening/player/:id` | 音文同步（词级高亮）、循环/倍速、点词弹词卡、拖选保存片段、快捷键（空格/←→/↑↓/Esc）；**本地素材（无字幕）可播放/变速/循环，导入 .srt/.json 字幕后逐句精听**（S6.5） |
| 听写 | `/listening/dictation/:id` | 逐句听写、✓✗~+ 判定标色、计分、显示答案、进度记录（本机）；**进入/刷新即有声音**（S6.5）；本地素材需先导入字幕 |
| 片段库 | `/listening/clips` | 片段卡片 + 简化思维导图（PC 端） |
| 下载页 | `/listening/download` | PC：多源搜索（CET通/Internet Archive/DuckDuckGo）+ 下载队列；**手机：直连 Internet Archive 搜索 → 直接下载到手机本地素材库**（S6.5，不需要连 PC） |
| 对话（S3） | `/chat` | 6 场景（六级口语/考研复试/日常口语/旅行生活/学术讨论/单词复习）、最近会话、翻译练习入口（PC 端） |
| 对话房间 | `/chat/:scene` | SSE 流式对话、[显示中文]、[纠错 ★]、[翻译此句]、目标词高亮与计数、[换一批]、历史会话；**🎤 点击录音 → ASR 回填（可编辑）**、**语音回复开关（自动播报）/ 每条消息 🔊 重听**（S4，PC/手机同构） |
| 翻译练习 | `/chat/translate` | 中→英 / 英→中、四级/六级/考研、内置题库 + [AI 换题]、批改（得分/错误点/参考译文/考点） |
| 设置 | `/settings` | 外观 / 学习 / 对话（上下文轮数 + **语音 TTS：音色/语速**，PC）/ **模型**（PC：LLM 三来源、llama.cpp 启停、Ollama 检测、ASR 目录）/ 数据（**导入导出（learning-export-YYYY-MM-DD.json）**、手机↔PC 同步说明（可折叠）、清除学习数据、存储持久化状态与备份提醒）/ **连接（手机/PWA：PC 后端地址 + 测试连接）** |

> 手机端（<768px 响应式）：单词、听力（PC 素材 + **本地素材/下载页**）、设置；对话/模型/转写/片段库提示"PC 端可用"。手机端单词发音走**系统 TTS（离线）**，PC 端仍是 Web Speech（S6.5）。

## 6. 自测清单

1. `dev.bat` 启动 → 单词/听力页可切换；顶栏状态点绿；
2. 单词三环节（S1.5）：开始学习 → ①看词翻译（自评 1~4）→ ②自动播发音后拼写 → ③看释义写单词 → 阶段指示（①翻译/②听写/③中译英）与阶段内进度正确；②③ 输错或点「忘记」→ 直接记 0 分并显示正确拼写+释义（进错题本）；
3. 错题本：听写/中译英答错或点「忘记」后本题结算即入错题本（首页「错题本」角标、`/words/wrongbook` 可移出）；下一次复习必现；导出 learning-export.json 含 wrongWords；
4. 听力素材库：导入音频（mp3）→ 时长正确；[转写] → 进度条 → 已转写 ✓；
5. 精听：播放、词级高亮、单句/区间循环、0.5~1.5 倍速、点句跳转、快捷键、点词弹词卡并加入自定义词书、拖选保存片段；
6. 听写：逐句播放、输入 → ✓✗~+ 判定、得分、显示答案（记 0 分）、进度记录；
7. 片段库：卡片播放/删除、简化导图节点播放；
8. 下载页：搜索 → 下载 → 进度 → 完成自动入素材库（网络源可达性依你的网络）；
9. 素材包：素材卡 [导出] → zip；[导入素材包] 同 zip → 提示已存在跳过；
10. 对话（S3）：`/chat` 6 场景卡片 → 进入场景 → 输入英文回车发送 → 逐字流式回复；[显示中文]/[翻译此句]（按消息缓存）、[纠错 ★]（异步卡片，可加入词书）；单词复习场景：选词书 → 目标词高亮 + 「本轮用到 X/N」+ [换一批]；
11. 翻译练习：选方向/难度 → 输入译文 → [提交批改] → 得分/错误点/参考译文/考点；[重做]/[下一题]/[AI 换题]；**拒答/未翻译/与原文无关会判 0~10 分并标「未完成翻译」**（服务端兜底，LLM 给高分也不会被采纳）；
12. 设置→模型（PC）：来源三选（云端 API / llama.cpp / Ollama）；llama.cpp 填引擎路径与模型（[自动探测]/[扫描]）→ [启动服务]（状态●运行中/PID）→ 对话可连通 → [停止服务] 端口释放；Ollama [检测] 拉模型；ASR 模型目录 [扫描] 切换；[保存] 写 `config.json` `resources.*`；[恢复默认] 清空路径；
13. RAG：对话中命中素材字幕时顶部显示「引用素材：…」（素材需已转写）；
14. 语音（S4）：对话页点击 🎤 → 变红+计时 → 再点结束 → 识别中 → 文本回填输入框（可编辑，不自动发送）；[取消] 丢弃；语音回复开关开启后助手回复自动播报（可打断）；每条消息 🔊 重听（播放中显示「停止」）；设置→对话（PC）切换音色/语速 → [保存] → 下次播报生效；断网或未配置 ASR 模型目录时 🎤 置灰并提示，文字对话不受影响；
15. 生词本（S5）：听力点词/对话纠错/翻译批改 → [加入生词本] → `/words/inbox` 显示来源（`听力 · 素材标题 · 第N句` / `对话 · 场景名` / `翻译练习 · 类型`）；重复加入提示「已在生词本」（保留首次来源）；选自定义词书 → [转入词书] 创建卡片并移出本；[移出]/[清空] 二次确认；
16. 同步（S5）：设置→数据 → [导出复习数据] 下载 `learning-export-YYYY-MM-DD.json`（含 decks/cards/logs/wrongWords/settings）；[导入复习数据] → 选文件 → 预览（来源/导出时间/版本 + 新增日志/去重/补建卡片/新建词书/错题本）→ 确认合并 → toast；[恢复导入前备份] 回滚；「手机 ↔ PC 同步操作说明」可折叠查看情形 A/B/C；
17. 构建：`cd app\frontend && npm run typecheck && npx vitest run && npm run build`；
    后端：`cd app\backend && .\.venv\Scripts\python.exe -m compileall -q app tests && .\.venv\Scripts\python.exe -X utf8 tests\test_s0_checks.py`（S2/S3/S4/S5 另有 `tests/test_s2_*.py`、`test_s3_*.py`、`verify_s2_api.py`、`verify_s3_api.py`、`verify_s4_api.py`）。
18. S6.5 手机端（真机/APK）：单词 🔊 发音正常（系统 TTS，离线可用；语速设置生效；无英文语音包时提示明确）；
19. S6.5 播放：连 PC 后精听/听写有声、循环/倍速正常；未连接时播放器显示「未连接 PC」提示（不再静默无声）；听写页直接进入/刷新后「播放本句」有声；
20. S6.5 手机独立下载：下载页搜索（Internet Archive）→ [下载] → 进度 → 完成提示 → 听力页「本地素材」可见 → 精听播放/变速/循环；导入字幕（.srt/.json）后可离线逐句精听与听写；删除本地素材同时清听写进度；容量不足/断网有明确提示；
21. S6.5 返回键：`/words`、`/listening`、`/settings` 按返回退出 App；精听/听写/下载等子页按返回上一级（无历史时回所属一级页）；**0.7.0+ APK 需用户/D 窗口构建**（本窗口不构建，步骤见 `打包说明.md`）。
22. S6.6 默认零暴露：`dev.bat` 启动后，用本机局域网 IP 访问 `:5173`、`:8000` 应失败（仅 127.0.0.1 可达）；
23. S6.6 令牌：`dev.bat lan` → 控制台打印令牌 → 手机（或本机用局域网 IP）不带令牌访问 `/api/materials` → 401；带 `X-Auth-Token`（或 `?token=`）→ 200；PC 本机访问无令牌 → 200；设置→连接 [生成令牌] 后旧令牌立即失效；
24. S6.6 限流与文档：连续快速请求超过 120 次/分钟 → 429「请求过于频繁」；lan 模式下访问 `/docs`、`/openapi.json` → 404；`POST /api/settings/resources` 改 `cloud.base_url` 但沿用掩码 key → 400；`/api/models/llama/start` 指向非 `llama-server.exe` → 400。后端自测：`tests/test_s6_6_security.py`（37 项）。

## 7. 常见问题

| 现象 | 处理 |
| --- | --- |
| npm install 报 EPERM | 受限环境用 `--ignore-scripts --cache .npm-cache`；或正常终端执行 |
| 端口 8000/5173 被占用 | `stop.bat` 兜底清理或关闭占用进程 |
| 后端状态点红 | 查看 `app/backend/logs/app.log`；确认 venv 依赖已装 |
| 转写报错/很慢 | 默认 CPU small（60s 音频约 12s）；确认 `config.json → asr.models` 路径存在；GPU 需 CUDA 12.8+cuDNN 9 |
| 转写报 `cublas64_12.dll not found` | GPU 不可用（CUDA 版本不匹配）→ 自动回退 CPU；想用 GPU 请安装 CUDA 12 运行时 |
| 精听无字幕 | PC 素材未转写：回素材库点 [转写]（PC 端）；**本地素材未导入字幕：本地素材卡 [导入字幕]（.srt/.json）** |
| 手机单词点 🔊 提示"不支持发音"/无声音 | 0.7.0 起手机走系统 TTS：确认系统「文字转语音」已安装英文语音包、媒体音量未静音；仍失败会 toast「系统未安装英文语音」 |
| 手机精听/听写无声 | 手机端不再静默：播放器顶部会显示「未连接 PC」（去 设置→连接 填地址，PC 用 `dev.bat lan` 启动）或「本地音频不可用」；也可直接用本地素材离线听 |
| 手机返回键退不出 App（0.6.0） | 0.7.0 已修复：一级页（单词/听力/设置）按返回即退出；请重装 0.7.0+ APK |
| 手机/浏览器访问 PC 提示 401「访问令牌缺失或错误」 | 后端处于 lan 模式：PC 用 `dev.bat lan` 启动时控制台打印的令牌，填到 设置→连接→访问令牌→[保存]；本机（127.0.0.1）访问不需要令牌 |
| 提示「请求过于频繁」 | per-IP 限流（默认 120 次/分钟）：稍等再试；批量操作可临时把 `backend/config.json` 的 `server.rate_limit_per_min` 调大或设 0 关闭 |
| 局域网连接不上 | S6.6 起默认只监听本机：需 `dev.bat lan`；并放行防火墙 5173/8000 |
| 改模型服务地址报「需重新输入 API Key」 | 安全策略：改 `base_url` 必须重输 key（防止已存 key 被转发到别的服务器） |
| 修改前端端口后接口跨域 | 同步修改 `app/backend/config.json` 的 `server.cors_origins`（T01-02） |
| 下载失败 | 该源网络不可达或链接失效：换数据源/稍后重试；失败会保留原始网页链接 |
| 录音无反应/提示"未识别到语音" | 确认浏览器允许麦克风（地址栏 🔒 图标 → 麦克风），点击录音后正常说话再点结束；ASR 模型目录在 设置→模型 配置 |
| 语音播报无声音 | edge-tts 需联网；检查系统音量与浏览器未静音；设置→对话 可换音色/语速 |

## 8. 数据与隐私

- 学习数据（词卡/日志/队列/听写进度/错题本）存浏览器 IndexedDB（本机，离线可用）；导出/导入在 设置→数据；
- **记录可靠性（S1.5 T1.5-9）**：单词评分与日志同一事务写入；清除全部学习数据/删除词书同时清学习队列与错题本；听写**提交/显示答案即保存**（返回/刷新不丢，本次成绩可复盘，进行中刷新有提示）；删除素材同步清本机听写进度（同 id 重导入进度校验失效）；转写任务完成态不再跨会话残留；
- 听力素材/片段/转写/下载存 `app/backend/library/`（不入 git；可随时删除）；
- **对话（S3）**：对话历史存 `app/backend/data/app.db`（SQLite：conversations/messages）；RAG 索引来自素材字幕（FTS5，自动增量）；LLM/ASR 资源路径存 `backend/config.json` 的 `resources.*`（**打包分发默认空值**，首次使用在 设置→模型 自动探测/手动选择；`api_key` 仅存后端、前端只显示掩码）；
- LLM 未配置时对话/纠错/翻译接口返回明确错误（对话页横幅提示并链到 设置→模型）；llama.cpp 服务由后端启动并由退出/lifespan 清理，无孤儿进程。

## 8.1 数据安全与备份（S2.5b）

学习数据**只存在本机浏览器**，以下情况会丢失：清理浏览器「Cookie 及其他站点数据」、更换浏览器/电脑、改用 `localhost:5173` 或手机 IP 等**不同地址**（IndexedDB 按 origin 隔离）、清理软件连带清理缓存。

应用已做的防护（S2.5b · T04b）：

| 防护 | 说明 |
| --- | --- |
| 请求持久化存储 | 启动时调用 `navigator.storage.persist()`（Chrome/Edge 支持）；设置→数据 显示「存储持久化：是 / 否 / 不支持」，未授予时可点「重新申请」 |
| 丢失检测告警 | 本地记录"已初始化 / 上次学习 / 上次导出 / 上次清除"标记；启动时若学习库为空但存在学习标记 → 顶部横幅提示"检测到学习数据缺失"，并引导从导出文件恢复；用户主动清除数据不会误报 |
| 初始化加固 | 首次初始化时若检测到已有复习日志，不会用新卡覆盖现有卡进度（按日志重放重建） |
| 备份提醒 | 设置→数据 显示「上次导出 / 上次学习」时间与警示文案；导入失败/校验失败时提示可用之前的 learning-export.json 恢复 |

**建议**：每学完一阶段到 设置→数据→导出复习数据，把 `learning-export.json` 存到网盘/U 盘；恢复时用 设置→数据→导入复习数据（按日志重放重算卡片，导入前自动快照，可一键恢复）。

> 局限说明：若浏览器**同时清除**了站点数据与本地存储标记（如手动"清除 Cookie 及站点数据"），应用无法区分"首次使用"与"被清理"，此时不会告警、也无从恢复——只能依赖你导出的 `learning-export.json`。

## 9. 契约与版本

- 契约版本：`app/shared/contracts/version.json`（**V0.2.0**，未变；S4 新增 /api/asr、/api/tts、/api/tts/voices、/api/settings/tts 属新增接口，数据契约不变；S5 无接口变更）；
- 应用版本：**0.7.2**（唯一手改点 `app/shared/contracts/version.json`；其余由 `node scripts/sync-version.mjs` 同步到 `main.py APP_VERSION` / `app/__init__.py` / `config.py` / `package.json` / `export-import.ts` / Android `versionName 0.7.2`+`versionCode 702` / 两份 README / `tests/verify_s3_api.py`；`--check` 供 CI 门禁）；
- 字段权威：`app/shared/contracts/contract.md`（Transcript/Line/Word、WordRecord、Card、ReviewLog、Deck、MaterialManifest、Message）。
- 语音（S4）：TTS 用 edge-tts 在线合成（`config.json` `tts.voice/rate`，默认 `en-US-AriaNeural`/1.0）；ASR 短语音（`/api/asr`）固定 **CPU int8**（8GB 显存与 llama.cpp 不冲突，全局串行）；S2 长转写仍按 `asr.device` 走 GPU。
- 同步（S5）：学习数据仅存本机 IndexedDB，手动导出/导入（合并语义：日志按 (cardKey, 时间) 去重、卡片由合并日志重放重建、自定义词书并集、错题本取 max/较新；导入前自动快照）；生词本不参与导出、不计入学习进度（转入词书后才建卡）。
- 安全（S6.6）：新增 config `server.api_token`（lan 模式令牌）/`server.rate_limit_per_min`（默认 120，0=关闭）/`server.lan_mode`；新增接口 `GET /api/settings/security`、`POST /api/settings/token`（仅本机）；**契约 V0.2.0 不变**。

## 9.1 安全与网络暴露（S6.6 · 必读）

| 场景 | 行为 |
| --- | --- |
| 默认 `dev.bat` | 前端 vite 与后端 uvicorn 都只监听 `127.0.0.1` → 局域网设备无法访问；`/docs`、`/openapi.json` 保留（仅本机可见） |
| `dev.bat lan` | 监听 `0.0.0.0`；**非本机来源的 API 请求必须携带访问令牌**（`X-Auth-Token`，音频资源用 `?token=`）；`/docs`、`/openapi.json` 关闭；Host 白名单为 localhost/127.0.0.1 + 本机私网 IPv4 |
| 令牌 | 首次 `dev.bat lan` 自动生成 32hex 写入 `backend/config.json` 并打印；设置→连接 [生成令牌] 可重生成（旧令牌立即失效）；PC 本机访问不需要 |
| 限流 | per-IP 120 次/分钟（`server.rate_limit_per_min` 可调，0=关闭），超限 429「请求过于频繁」 |
| 路径/执行防护 | 素材包 id 白名单 + 库根包含校验；llama 引擎必须是 `llama-server(.exe)`，lan 模式限允许目录；改云端 `base_url` 必须重输 API Key |
| APK | `allowBackup=false`（0.7.1 起）；仍为 debug 签名（正式分发前换 release 签名） |
| 隐私数据流 | 云端 LLM（对话内容）、edge-tts（播报文本）、Internet Archive（下载 IP）为外部服务；`config.json` 的 API Key 明文存储（已 gitignore） |

## 9.2 开发质量护栏（S6.7）

| 护栏 | 命令 | 说明 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | TS strict 0 error |
| 代码规范 | `npm run lint` | ESLint flat config（TS + React Hooks）；0 error，历史告警不阻断 |
| 单测 + 组件测试 | `npx vitest run` | 115 例：lib（node）+ 页面/组件（jsdom + Testing Library：StudyPage 三环节 / ChatRoom 流式+纠错 / 导入预览） |
| 构建 | `npm run build` | Vite 生产构建 + PWA 预缓存 |
| 后端 | `python -m compileall -q app tests` + `python tests/test_s6_6_security.py` | 安全回归 37 项 |
| E2E（无浏览器） | `node tests/e2e/smoke.e2e.mjs`、`node tests/e2e/security.e2e.mjs` | 冒烟 + 安全链路（401/200/docs 404/429/穿越） |
| 版本一致性 | `node scripts/sync-version.mjs --check` | 单一来源 `shared/contracts/version.json`，改一处同步 10 处 |
| CI | `.github/workflows/{ci,nightly}.yml` | push/PR：web + backend + version；夜间 E2E |

- 3 个高风险页面已收敛到 `lib/studyStore.ts`、`lib/chatStore.ts`、`lib/settingsStore.ts`（页面不再直接操作 Dexie 多表）；
- 其余 8 个直连页面（Dictation/Listening/Words/Chat/Favorites/Inbox/Stats/WrongBook）按计划渐进迁移；
- 任务表上限：下载 200 / 转写 200（+1h 终态 TTL）；`security.allowed_roots` 改为 config 驱动；旧 `llm.*` 字段已标注 `TODO(0.8)` 兼容期。

## 10. 安卓 App / PWA（S6 · S6.5 · S6.6）

- 安卓 App：Capacitor 工程见 `app/frontend/android`；构建步骤见 [`打包说明.md`](./打包说明.md)（需 Android SDK；`dev.bat` 不构建 APK；本窗口只交付源码与 `npx cap sync` 后的 Web 产物）；
- **手机端发音（S6.5 · A1）**：单词 🔊 走系统 TTS（离线可用，语速 0.5~2.0）；PC 仍 Web Speech；系统无英文语音包时首次提示；
- **手机端播放（S6.5 · B/C）**：精听/听写音频 URL 绝对化 + 听写页进入即加载音频；未连接 PC 时播放器显示「未连接 PC」并可跳转设置；
- **手机独立听力链路（S6.5 · E2'/E3'，不需要 PC）**：听力 → [下载素材] → 直连 Internet Archive 搜索 → 下载到手机本地素材库（`Documents/Materials` + IndexedDB 元数据）→ 本地素材可离线播放/变速/循环；导入字幕（.srt/.json）后可离线逐句精听与听写；本地素材支持删除（同步清听写进度）；
- **手机端导出素材包（S6.5 · E1）**：PC 素材卡 [导出] → App 文档目录 + 系统分享面板（导出到手机需要连接 PC 后端）；
- **返回键（S6.5 · D）**：一级页（单词/听力/设置）退出 App；子页返回上一级；
- 手机连接 PC（可选）：PC 运行 `dev.bat lan` → App 设置→**连接** 填 `http://<PC-IP>:8000` + **访问令牌**（S6.6）→ [测试连接]（用输入框地址即时测试）→ [保存]；
- 手机端仅单词/听力/设置三页（对话入口不出现，直接访问会自动回到单词页）；转写/编辑/译文/删除/片段库等仍为 PC 端操作；
- PWA：PC 浏览器（Chrome/Edge）打开后可从地址栏安装；局域网 http 页面无法安装 PWA，手机安装体验以 APK 为准。

