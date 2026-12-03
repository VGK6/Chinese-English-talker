/** S6.7（FIX-Q6）：设置页数据门面（store）。
 *
 * 设置页涉及的学习设置读写、导出/导入（含合并与快照）、清除数据都经此进入，
 * 页面不再直接 import db / 直接拼装多表操作。
 */
import type { ExportFile, MergePlan } from "./merge";
import { applyImport, buildExportFile, downloadExport, exportFileName, hasSnapshot, previewImport, restoreSnapshot } from "./export-import";
import { clearAllLearning } from "./decks";
import { getLearningSettings, getSetting, saveLearningSettings, type LearningSettings } from "./settings";

export interface SettingsView {
  learning: LearningSettings;
  /** 对话上下文轮数（默认 10） */
  chatRounds: number;
}

/** 设置页初始化数据（学习设置 + 对话轮数） */
export async function loadSettingsView(): Promise<SettingsView> {
  const [learning, chatRounds] = await Promise.all([
    getLearningSettings(),
    getSetting<number>("chatContextRounds", 10),
  ]);
  return { learning, chatRounds };
}

/** 保存学习设置（每日新词/复习上限） */
export async function saveLearning(settings: LearningSettings): Promise<LearningSettings> {
  return saveLearningSettings(settings);
}

export interface ExportOutcome {
  fileName: string;
}

/** 导出学习数据（learning-export-YYYY-MM-DD.json；浏览器下载 / 原生 Filesystem+Share） */
export async function exportLearningData(): Promise<ExportOutcome> {
  const file = await buildExportFile();
  const name = exportFileName();
  await downloadExport(file, name);
  return { fileName: name };
}

export interface ImportPreview {
  file: ExportFile;
  plan: MergePlan;
  fileName: string;
}

/** 选择导入文件 → 校验 + 合并预览 */
export async function previewImportFile(file: File): Promise<ImportPreview> {
  const raw = JSON.parse(await file.text()) as unknown;
  const { file: parsed, plan } = await previewImport(raw);
  return { file: parsed, plan, fileName: file.name };
}

/** 应用导入（内部先自动快照，失败自动回滚） */
export async function applyImportFile(file: ExportFile, useFileSettings: boolean) {
  return applyImport(file, useFileSettings);
}

/** 是否存在「导入前备份」 */
export async function hasPreImportSnapshot(): Promise<boolean> {
  return hasSnapshot();
}

/** 恢复到导入前备份 */
export async function restorePreImportSnapshot(): Promise<boolean> {
  return restoreSnapshot();
}

/** 清除全部学习数据（卡片/日志/错题本/进度；词表保留） */
export async function clearLearningData(): Promise<void> {
  await clearAllLearning();
}
