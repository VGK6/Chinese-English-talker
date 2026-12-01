# S6 补充记录 · GitHub 推送（05）

> 阶段：S6 收尾 · 日期：2026-12-02 · 仓库：<https://github.com/VGK6/Chinese-English-talker>

## 1. 用户指令

- 「验收都通过，请你把源码上传到 GitHub 仓库 https://github.com/VGK6/Chinese-English-talker」
- 追问答复：**主要推送 app 文件夹下的源代码；out-resources 的内容不用推送**。

## 2. 执行方式（过滤副本推送，本地仓库/存档坐标不变）

原仓库历史含 `out-resources/ffmpeg-*` 三个约 105MB 二进制（超出 GitHub 单文件 100MB 硬限制，直推会被拒）。采用**临时过滤副本**推送：

1. `git fast-export --all -- app .gitignore` → `git fast-import` 到临时 bare 仓库（保留完整提交历史与 tag，仅保留 `app/` 与根 `.gitignore`；out-resources / WorkLog / backups 等不进 GitHub）；
2. 推送到 `https://github.com/VGK6/Chinese-English-talker.git`：
   - `develop` → `main`（默认分支）
   - `develop` → `develop`
   - 全部 12 个阶段 tag（s0-platform-base-v1 … s6-packaging-v1）
3. 临时目录 `.tmp-push/` 已删除；本地 `develop` 与 backups 原样保留（存档坐标不变）。

## 3. 结果

- 远端分支：`main`、`develop`；远端 tag：12 个（ls-remote 核对通过）；
- 过滤副本约 18MB，最大文件 4.5MB（内置词库 JSON），无 >100MB 文件；
- 本地仓库未设置 origin（避免误推完整历史/大文件）；如需更新 GitHub 副本，重复 §2 的过滤推送流程。

## 4. 说明

- GitHub 副本仅含 `app/`（前后端源码、Capacitor android 工程、docs/打包说明、tests 等）与根 `.gitignore`；WorkLog 记录、out-resources 资源、backups 不入 GitHub；
- 仓库为公开仓库时，注意 `app/backend/config.json` 等运行期配置不入库（.gitignore 已排除），无真实 API Key 被推送。
