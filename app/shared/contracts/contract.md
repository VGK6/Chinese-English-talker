# 共享契约 A（数据模型）· V0.2.0

> 状态：**新建基线**（S0/F00 产出，2026-11-02，用户已批准）。
> 依据：`05-最终产品蓝图-v1.md` §4.5/§4.6/§5.1/§6.2；`原始规划.md` §7.1。
> 同目录三件套：`types.ts`（前端）、`models.py`（后端 Pydantic）、`version.json`（版本）。
> **本文件为字段唯一权威定义，types.ts 与 models.py 必须与本节逐字段一致；变更须递增版本并经用户批准（蓝图 §十一）。**

## 0. 版本与变更规则

- 当前版本 **V0.2.0**（2026-11-04，S1.5 新增 WrongWord）；`version.json` 同步记录 contract/frontend/backend 三端版本；
- 只增不改：新字段以向后兼容方式追加（可选字段），删除/改名须升主版本并经用户批准；
- 变更流程：提交变更请求 → 用户批准 → 递增版本号 → 三端文件同步修改 → T 窗口核对。

## 1. 听力转写（Transcript / Line / Word）

沿用现有项目 `out-resources/English/app/models.py` 的 JSON 结构，**原样使用**（毫秒整数时间戳）。

```
Transcript = { lines: Line[], source_path: string }
Line       = { text: string, start_ms: int, end_ms: int, words: Word[], translation: string }
Word       = { text: string, start_ms: int, end_ms: int }
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `lines[].text` | string | 句文本 |
| `lines[].start_ms` / `end_ms` | int | 句起止（毫秒） |
| `lines[].words[]` | Word[] | 词级明细（逐词时间戳） |
| `lines[].translation` | string | 句译文（无则空串） |
| `source_path` | string | 素材音频路径（相对/绝对均可，载体自定） |

## 2. 单词模块（WordRecord / Card / ReviewLog / Deck）

### WordRecord（词内容，来自 ECDICT 考纲子集 + Qwerty 词表）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `word` | string | 单词 |
| `phonetic_uk` / `phonetic_us` | string | 英/美音标 |
| `trans` | string | 中文释义（可含多义，用分号分隔） |
| `pos` | string | 词性（如 v./n./adj.） |
| `tags` | string[] | 考纲标签（`cet4`/`cet6`/`ky`…） |
| `freq` | int | 词频 |

**不含收藏标记**：`favorite` 属于 Card，视图层合并展示（蓝图 §4.6）。

### Card（学习卡片，ts-fsrs 派生）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `cardKey` | string | **`word@deck`**（如 `abandon@cet4`） |
| `deck` | string | 内置词书 id：`cet4`/`cet6`/`kaoyan`；或自定义词书 id：`custom-<8位hex>` |
| `word` | string | 单词 |
| `state` | 0\|1\|2\|3 | 0 新 / 1 学习 / 2 复习 / 3 重学 |
| `stability` / `difficulty` | float | ts-fsrs 记忆参数 |
| `due` | string | 到期日（ISO 日期，如 `2026-10-29`） |
| `reps` / `lapses` | int | 复习次数 / 遗忘次数 |
| `lastReview` | string | 最近复习时间（ISO） |
| `favorite` | bool | 收藏标记（不影响到期与调度） |

### ReviewLog（复习日志，append-only，同步核心）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `cardKey` | string | 同 Card.cardKey |
| `rating` | `again`\|`hard`\|`good`\|`easy` | 自评 1~4 对应 |
| `reviewedAt` | string | ISO 时间（同步去重键之一） |
| `elapsedMs` | int | 思考耗时（毫秒） |

### Deck（词书）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | builtin：`cet4`/`cet6`/`kaoyan`；custom：`custom-<8位hex>` |
| `name` | string | 名称（≤20 字） |
| `type` | `builtin`\|`custom` | 类型 |
| `words` | string[] | 词表（仅 custom 生效；内置词表来自数据文件） |

### WrongWord（错题本记录，V0.2.0 / S1.5，蓝图 §4.8）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `word` | string | 单词 |
| `deck` | string | 所属词书（按 `word@deck` 唯一） |
| `wrongCount` | int | 答错次数（累计；一次复习中同一词只计一次） |
| `reviewCount` | int | 作为错题出现的复习次数（注入队列时 +1） |
| `addedAt` | string | 首次进入错题本时间（ISO） |
| `lastWrongAt` | string | 最近一次答错时间（ISO） |
| `lastReviewAt` | string | 最近一次作为错题出现的时间（ISO） |

**触发**：单词复习三环节（S1.5 阶段②听写 / 阶段③中译英）任一得 0 分，结算时进入错题本（`wrongCount+1`，一次复习只计一次）；
**出现**：进入后下一次复习必现；后续每轮随机抽取 `min(错题本词数, 5)` 个（按 `wrongCount` 加权）；
**移出**：仅手动移出（错题本页，二次确认）；答对不自动移出。

## 3. 素材包（MaterialManifest）

`material-package.zip` = `manifest.json` + `audio/*` + `transcripts/*.json`（Transcript 结构）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `format` | `"listen-material"` | 固定 |
| `version` | string | 契约版本（如 `0.2.0`；导入兼容 `0.1.0`） |
| `exportedAt` | string | ISO 时间 |
| `materials[].id` | string | `mat-<8位hex>` |
| `materials[].title` | string | 标题 |
| `materials[].audio` | string | zip 内相对路径：`audio/xxx.mp3` |
| `materials[].durationMs` | int | 时长（毫秒） |
| `materials[].sourceTag` | string | 来源标签：`cet4`/`cet6`/`kaoyan`/`other` |
| `materials[].tags` | string[] | 自定义标签 |
| `materials[].transcript` | string? | zip 内相对路径：`transcripts/xxx.json`；未转写为 `null` |
| `materials[].translated` | bool | 是否已含译文 |

导入校验：`format` 不符/版本不支持 → 拒绝；缺 `transcript` → 允许但标记"未转写"；音频或字幕文件缺失 → 拒绝该条；重复素材按 `id` 去重。

## 4. 对话消息（Message）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `conversationId` | string | 会话 id |
| `role` | `user`\|`assistant` | 角色 |
| `textEn` / `textZh` | string | 英文原文 / 中文译文 |
| `audioPath` | string? | 语音文件路径（语音对话） |
| `createdAt` | string | ISO 时间 |

## 5. cardKey 规则

`cardKey = word@deck`（如 `abandon@cet4`、`invoice@custom-a1b2c3d4`）。同一单词出现在不同词书 → 不同卡、不同进度；收藏为卡属性（蓝图 §4.1）。

## 6. 日志合并语义（learning-export.json，F05 实现）

1. **日志去重**：按 `(cardKey, reviewedAt)` 去重；两端相同秒级日志保留一条；
2. **状态重算**：卡片状态**永远由合并后的日志按 ts-fsrs 重放**得到，不信任导出文件里的 `cards` 字段（避免跨端冲突）；
3. **新卡补建**：日志引用了本地不存在的 cardKey → 先建卡（state=0）再重放；
4. **设置取舍**：`settings` 默认保留本地设置，导入时弹窗询问；
5. **校验**：`format` 不匹配或字段缺失 → 拒绝导入，不写库；
6. **回滚**：导入前自动备份本地快照，失败可一键恢复；
7. **词书合并**：内置词书忽略；自定义词书按 id：本地无 → 创建（含词表），本地有 → 词表取并集去重；
8. **错题本合并**（V0.2.0）：按 `word@deck` 去重；`wrongCount` / `reviewCount` 取 max；时间（`lastWrongAt` / `lastReviewAt`）取较新，`addedAt` 取较早。

导出文件 Schema 见蓝图 §4.5（`format: "cet-vocab-export"`，V0.2.0 增加 `wrongWords[]`）。

## 7. 变更记录

### 2026-11-02（F00 窗口）· V0.1.0 创建
- 按蓝图 §4.5/§4.6/§5.1/§6.2 建立字段基线；Transcript/Line/Word 原样沿用现有 models.py；
- 用户批准蓝图时一并批准本契约基线。

### 2026-11-04（S1.5 窗口）· V0.2.0
- 新增 `WrongWord` 错题本模型（蓝图 §4.8，用户 2026-11-03 拍板）；
- 导出 `learning-export.json` 增加 `wrongWords[]` 与合并规则（max / 较新）；
- `version.json`、`types.ts`、`models.py`、`package.json`、`backend` 版本六处同步 0.2.0；
- 素材包 `version` 字段说明同步；backend 素材包导入兼容 0.1.0 旧包。

