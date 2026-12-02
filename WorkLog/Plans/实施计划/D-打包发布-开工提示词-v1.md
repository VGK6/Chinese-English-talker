# D（打包发布）· 开工提示词 v1

> 用途：直接粘贴给 D 文档打包窗口（新会话）使用；内容自包含，D 窗口按此开工。
> 依据：`每次开始任务前必须阅读.md` 第六节（D 窗口职责）、`13-S6-实施计划-v1.md` §7/§8/§9、`05-最终产品蓝图-v1.md`（v2.8，§十二/§十三/§十四）、`06-阶段实施总纲-v1.md`、`WorkLog/Logs/S6/00~04`、`WorkLog/测评结果/T01~T10`、`WorkLog/工作铁则.md`。
> 授权变更（2026-12-02）：**用户已授权 D 窗口安装 Android SDK 组件并构建 APK**（此前 T10 D1「APK 交用户」作废）。D 窗口执行本提示词第九节前，仍须按铁则 #25 向用户说明用途（写 `D:\Dev\android-sdk`、写 `~\.gradle`、联网下载）——用户已授权，可直接执行。

---

## 提示词正文

```
【身份】你是本项目的 D 文档打包窗口。本窗口唯一任务：完成最终发布打包（含补装 Android SDK 组件、构建 debug APK）+ 对外文档（release-version/），使项目可被他人复现安装、运行、交付，并产出最终归档 bundle。
【工作目录】D:\software-develop\Chinese-English_talker

一、开工必读（按顺序全部读完再动手）
1. 每次开始任务前必须阅读.md（第六节 D 窗口职责：README、使用说明、打包与运行说明、版本记录、已知问题与限制说明；收工在 release-version/ 写说明文档、完成打包工作）
2. WorkLog/工作铁则.md（四部曲、四件套、只增不改；D 铁则：不改业务代码和共享契约、不擅自发布或覆盖用户数据；铁则 #25 执行授权：写工作区外/联网下载前说明用途）
3. 原始规划.md（v2 基线）
4. WorkLog/Plans/起步规划/05-最终产品蓝图-v1.md（v2.8；§十二 验收标准、§十三 风险与后置项、§十四 功能-窗口映射）
5. WorkLog/Plans/起步规划/06-阶段实施总纲-v1.md（阶段划分 S0~S6 + 打包段；D 打包发布）
6. WorkLog/Plans/实施计划/13-S6-实施计划-v1.md（§7 D 窗口交付物；§8 验收；§9 用户准备清单）
7. WorkLog/Logs/S6/00~04（S6 交付与交接；04 交接记录 §2.3 明确 D 窗口待办）
8. WorkLog/测评结果/T01~T10（全部测评报告，作为「已知问题与限制」来源；T10 §13 对 D 窗口的注意事项）
9. app/docs/README.md（172 行使用说明，含 §10 安卓 App/PWA）、app/docs/打包说明.md（71 行技术打包流程）、app/scripts/build-apk.bat
10. app/ 现有工程（develop@6c3c91f；tag s6-packaging-v1；应用 0.6.0；契约 0.2.0）

二、现状核查结论（已由 P 核查，直接基于此动手）
- 交付进度：S0~S6 全部 merge develop（--no-ff），tag s0~s6 齐全；bundle 已备份至 backups/（最新 s6-packaging-20261202，76,405,114B）；T01~T10 测评报告齐全（T10 已入库）；
- 应用版本 0.6.0（六处一致：__init__/main.py APP_VERSION/config.py/package.json/version.json frontend+backend），契约 V0.2.0（无契约变更）；
- 已有文档：app/docs/README.md（使用说明完整）、app/docs/打包说明.md（技术打包流程 71 行）、build-apk.bat（4 步构建脚本 + 失败提示）；T10 判定 §7 验收「D 文档齐全、安装说明可复现」PASS（技术层）；
- release-version/ 为空——本窗口核心缺口（对外发布文档目录）；
- Android SDK 环境（2026-12-02 复核）：D:\Dev\android-sdk 的旧组件（platforms/build-tools/platform-tools）已清空，现仅有 cmdline-tools 22.0（D:\Dev\android-sdk\cmdline-tools\bin\sdkmanager.bat，新版可运行，带 --sdk_root 参数）；ANDROID_HOME 已设系统级=D:\Dev\android-sdk；JAVA_HOME 未设（系统默认 Java 24；JDK 21 已就绪于 C:\Program Files\Microsoft\jdk-21.0.8.9-hotspot）；platforms/build-tools/platform-tools 未安装（无 adb、无设备）。→ 本窗口负责补装（见第九节）。
- 沙箱限制（已实测）：默认沙箱无法写 D:\Dev、~\.gradle，且 dl.google.com 直连失败；用户已授权本窗口补装与构建，执行时按铁则 #25 说明用途（写 D:\Dev\android-sdk、写 ~\.gradle、联网下载）后继续；若网络仍不通，记录环境障碍并转为「用户本机执行 + 窗口指导」模式，不伪造构建结果。
- 已知问题汇总（均低/信息级，接受为遗留）：T07 遗留（S3-01/02/03/04/12）、T08 遗留（S4-01/02/04/05/07/08）、T09 遗留 7 条（S5-*）、S6-01~07（S6-01 测试连接用已保存地址、S6-02 sync 行尾 churn、S6-03 versionName 1.0、S6-05 precache 重复、S6-06 同源无后端降级提示、S6-07 局域网 origin 需真机确认）；均不阻断发布，写入「已知问题与限制」。

三、交付范围
1. release-version/ 对外文档（中文，五件套）：
   a. 00-发布说明.md：发布内容、版本 0.6.0、契约 0.2.0、交付物清单、PC 端/手机端获取方式、数据备份提醒（学习数据仅存本机浏览器，定期导出 learning-export-YYYY-MM-DD.json）
   b. 01-版本记录.md：0.1.0→0.6.0 各阶段要点（S0 外壳/S1 单词/S1.5 三环节+错题本/S2 听力/S2.5 修复/S2.5b 数据防护/S3 对话/S3.5 评分修复/S4 语音/S5 打通与同步/S6 打包）
   c. 02-安装与运行.md：PC 端（Python 3.11 venv + npm + dev.bat/stop.bat，端口 8000/5173）；模型配置（设置→模型：云端 API / llama.cpp / Ollama 三来源 + ASR 模型目录 + 首次引导）；手机端（APK：按第九节构建/或 build-apk.bat；PWA 安装；连接 PC 步骤：填 http://<PC-IP>:8000 → 先[保存]再[测试连接]（规避 S6-01））
   d. 03-已知问题与限制.md：汇总 T01~T10 遗留 + 蓝图 §十三 后置项（发音评测/挖空听写/云同步/离线 TTS 等）；手机端无对话/语音（路由重定向）；局域网 http 明文需 cleartext + CORS；TTS 需联网；数据在本机浏览器，清理站点数据会丢失
   e. 04-开源许可清单.md：React/Vite/TS/Tailwind/React Router/vite-plugin-pwa、FastAPI/uvicorn/pydantic/faster-whisper/edge-tts/requests/openai、ts-fsrs、Dexie、Capacitor 插件、Qwerty Learner 词库、ECDICT、ffmpeg；注明许可证类型与数据来源
2. 打包工作：
   a. 版本一致性核对表：应用 0.6.0（六处）、契约 0.2.0、Android versionName（S6-03：建议把 android/app/build.gradle 的 versionName 改为 "0.6.0"、versionCode 按需；改前报批，属打包配置改动）
   b. 前端生产构建可复现：npm run build 产物核对（dist/manifest.webmanifest、sw.js、precache、dicts/icons）
   c. Android SDK 补装 + debug APK 构建（第九节步骤；用户已授权）
   d. 最终归档：打 tag（建议 d-release-v0.6.0）→ git bundle 到 backups/（命名 Chinese-English_talker-release-0.6.0.bundle）→ git bundle verify 通过
   e. 入口索引：release-version/ 内文档自包含可导航；如需改 app/docs/README.md 等已验收文件，按铁则 #27 报批（默认只写 release-version/ 不碰既有文件）
3. 收尾记录：WorkLog/Logs/D/ 四件套（00 决策/01 改动/02 测试/03 交付/04 交接）；若用户确认 T10 结论，可补记 WorkLog/Logs/S6/05-验收确认.md（S6 工程部分验收 + 7 条问题接受）
4. 说明：本窗口不做最终验收（T 总测由 T 窗口另做，若用户要求）；D 只负责发布打包与文档

四、已确认决策（不得偏离）
1. 发布版本 0.6.0、契约 0.2.0；六处版本一致；不改业务代码与共享契约（D 铁则）
2. release-version/ 为对外文档目录（中文）；不覆盖用户学习数据；不擅自发布
3. **APK：用户已授权 D 窗口补装 Android SDK 组件（cmdline-tools 已在）并构建 debug APK**（第九节）；若网络/环境仍不通，记录障碍并转为用户本机执行，不伪造结果
4. 不触碰 out-resources/**；不改 S0~S6 已验收文件（确需改按铁则 #27 逐文件列修改建议报批；versionName 属打包配置，改前说明）
5. 数据安全提醒（学习数据仅存本机浏览器，定期导出备份）写入发布说明

五、流程要求（严格遵循）
1. 先提交本窗口功能蓝图（文档清单/打包步骤/版本核对/修改建议清单）→ 用户批准后才写文档与打包
2. 修改建议报批（铁则 #27）：若需改 app/docs/README.md、打包说明.md、根 README 等已验收文件，逐文件列路径/内容/原因/影响面
3. 版本/标签/备份：git tag d-release-v0.6.0；bundle 备份到 backups/；git bundle verify 通过；记录 commit/tag/bundle 坐标
4. 记录：WorkLog/Logs/D/ 四件套；release-version/ 交付文档；只增不改
5. 环境注意：执行第九节前按铁则 #25 说明用途（写 D:\Dev\android-sdk、写 ~\.gradle、联网下载），用户已授权可执行；若沙箱仍拒绝写入，切换「用户本机终端执行 + 窗口提供命令」模式；不假设可 spawn 桌面进程

六、用户准备清单（用户准备，D 直接使用）
| 资源 | 说明 | 来源 |
| --- | --- | --- |
| Android SDK 目录 | D:\Dev\android-sdk（cmdline-tools 22.0 已装、ANDROID_HOME 系统级已设；platforms/build-tools/platform-tools 由本窗口补装） | 用户已备 + 本窗口补装 |
| JDK 21 | C:\Program Files\Microsoft\jdk-21.0.8.9-hotspot（设 JAVA_HOME；构建用） | 用户已备 |
| 网络 | sdkmanager 下载组件（platform-tools/platforms/build-tools ≈1.5~2GB）+ Gradle 9.8.2 首次下载（≈200MB） | 用户环境 |
| 执行授权 | 用户已授权写 D:\Dev\android-sdk 与 ~\.gradle、联网下载（铁则 #25 执行前说明用途） | 用户已授权 |
| 签名证书（可选） | 正式分发签名；debug 包无需 | 用户自备 |
| 手机真机（Android 8+，可选） | 安装 APK 验证 TabBar/离线/导出 | 用户自备 |
| USB 数据线或文件传输方式 | 安装 APK / 拷贝导出文件 | 用户自备 |

七、验收
1. release-version/ 五件文档齐全，按 02-安装与运行 从零可复现（PC 端启动、手机端获取、模型配置、数据备份）；2. 版本一致（0.6.0 / 契约 0.2.0 / Android versionName 若改）；3. Android SDK 组件安装成功（platform-tools/platforms-android-37/build-tools 存在，sdkmanager --list_installed 可查，adb version 可用）；4. debug APK 构建成功（app/frontend/android/app/build/outputs/apk/debug/app-debug.apk 存在，`gradlew assembleDebug` BUILD SUCCESSFUL）；5. 最终 bundle 可恢复（git bundle verify 通过；可额外用临时目录 git clone 验证）；6. 已知问题清单覆盖 T01~T10 遗留与蓝图 §十三 后置项；7. 未覆盖用户学习数据、无孤儿进程、git 工作树干净（仅用户未跟踪文件）；8. 交付坐标（commit/tag/bundle 路径/verify 记录/APK 产物）写入 03-交付说明与 04-交接记录

八、交付物
release-version/ 五份文档（00~04）、WorkLog/Logs/D/ 四件套（含 04 交接记录：bundle 坐标/verify/APK 构建结果/用户待确认项）、版本一致核对表、debug APK 产物（app-debug.apk，路径与大小）、Android SDK 补装记录（组件版本清单）、S6 05-验收确认（用户确认后补记）

九、Android SDK 环境补装与 APK 构建（本窗口执行，用户已授权）
【前置检查（先跑）】
1. `$env:JAVA_HOME = 'C:\Program Files\Microsoft\jdk-21.0.8.9-hotspot'`（或用户级 setx JAVA_HOME；sdkmanager 与 Gradle 都要）
2. 确认：`D:\Dev\android-sdk\cmdline-tools\bin\sdkmanager.bat` 存在；`adb` 尚无（platform-tools 未装）
【步骤 A：让 sdkmanager 识别 SDK 根（二选一）】
A1. 直接用 `--sdk_root=D:\Dev\android-sdk` 参数（无需移动文件）
A2. 或把 cmdline-tools 移入标准位置：在 D:\Dev\android-sdk\cmdline-tools\ 下建 latest\，把 bin/lib/等移进 `cmdline-tools\latest\`
【步骤 B：接受许可并安装组件】
1. `D:\Dev\android-sdk\cmdline-tools\bin\sdkmanager.bat --sdk_root=D:\Dev\android-sdk --licenses`（全部输入 y）
2. 先查版本：`... --list | findstr /i "android-37 build-tools platform-tools"`
3. 安装：`... --sdk_root=D:\Dev\android-sdk "platform-tools" "platforms;android-37" "build-tools;37.0.0"`
   - 若 `build-tools;37.0.0` 不存在，改用 --list 中最新 build-tools（如 36.1.0）；platforms 必须 android-37（variables.gradle：compileSdkVersion=37）
   - 下载量约 1.5~2GB，耗时较长，可用后台任务并记录日志
【步骤 C：验证】
1. `D:\Dev\android-sdk\platform-tools\adb.exe version`（应有输出）
2. `D:\Dev\android-sdk\cmdline-tools\bin\sdkmanager.bat --sdk_root=D:\Dev\android-sdk --list_installed`（含 platform-tools / platforms;android-37 / build-tools）
3. 工程 `app/frontend/android/local.properties` 写入 `sdk.dir=D:\\Dev\\android-sdk`（或依赖 ANDROID_HOME；二者其一）
【步骤 D：构建 debug APK】
1. `cd app\frontend` → `npm run build`（产物 dist/，含 manifest/sw）
2. `npx cap sync android`（S6-02 已知：会改写 capacitor.settings.gradle / app/capacitor.build.gradle 行尾产生脏文件；构建后 git checkout 还原，勿提交）
3. `cd android` → `gradlew.bat assembleDebug`（首次会下载 Gradle 9.8.2 + 依赖，需网络；JDK 21 运行）
4. 成功标志：BUILD SUCCESSFUL；产物 `app\frontend\android\app\build\outputs\apk\debug\app-debug.apk`
【步骤 E：失败处理】
- 网络不通（dl.google.com 下载失败）：记录错误；建议用户在 PC 本机终端（无沙箱）执行同样命令，窗口提供命令与日志判读；不伪造「构建成功」
- Java 版本问题：确认 JAVA_HOME=JDK21（Gradle 9.8.2 支持 Java 17+；系统默认 24 若异常则用 21）
- build-tools 版本不存在：以 --list 实际版本为准
- 构建后若需装真机：`adb install -r app-debug.apk`（需手机开 USB 调试；无设备则记录待用户）
【可选】S6-03：把 android/app/build.gradle versionName "1.0" → "0.6.0"（versionCode 1→2 可选）——改前报批（打包配置），改后重新 assembleDebug
```

---

## 使用说明

1. 整段复制粘贴给新开的 D 窗口；
2. D 先输出「已读清单 + 功能蓝图（文档清单/打包步骤/版本核对/修改建议）」→ 您批准后动手；
3. D 执行第九节时按铁则 #25 先说明用途（写 `D:\Dev\android-sdk`、`~\.gradle`、联网下载）——您已授权，可继续；若其沙箱仍拒写，D 会切换为您本机终端执行 + 命令指导；
4. 打包完成后您的最终验收清单：PC 端 `dev.bat` 启动可访问 → `app-debug.apk` 构建产物存在 → 真机安装冒烟（若连设备）→ 按 02-安装与运行 复现 → 确认 bundle 坐标；
5. 若后续需要「T 总测」（最终全量验收测评），由 T 窗口按蓝图 §十二 执行，D 窗口不做最终验收。
