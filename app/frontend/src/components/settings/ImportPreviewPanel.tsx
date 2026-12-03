import type { ImportPreview } from "../../lib/settingsStore";

interface ImportPreviewPanelProps {
  data: ImportPreview;
  useFileSettings: boolean;
  onToggleUseFileSettings: (value: boolean) => void;
}

/** S6.7：从 SettingsPage 抽出的导入预览面板（统计 + 旧版文件提示 + 是否采用文件内设置）。
 *
 * - 旧版文件判定改为**字段判定**（`wrongWords` 是否存在），不再用版本号正则（S5-03）；
 * - 纯展示 + 受控勾选，便于组件测试与复用。
 */
export default function ImportPreviewPanel({ data, useFileSettings, onToggleUseFileSettings }: ImportPreviewPanelProps) {
  const { file, plan } = data;
  const legacy = !Array.isArray(file.wrongWords);
  return (
    <div className="rounded-btn bg-bg p-3 text-xs leading-relaxed">
      <div className="mb-1 text-muted">
        来源：{file.source.device === "phone" ? "手机" : "PC"}
        {file.source.appVersion ? `（v${file.source.appVersion}）` : ""} · 导出时间：
        {new Date(file.exportedAt).toLocaleString("zh-CN")} · 文件版本 {file.version}
      </div>
      {legacy && <div className="mb-1 text-amber-600">旧版文件（不含错题本），错题本按 0 条处理</div>}
      <div>
        新增日志 {plan.newLogCount} 条 · 重复跳过 {plan.duplicateLogCount} 条
      </div>
      <div>
        补建卡片 {plan.newCardKeys.length} 张 · 新建自定义词书 {plan.createdDeckIds.length} 本 · 错题本新增 {plan.newWrongWordCount} 条
      </div>
      {plan.deckWordAdds.length > 0 && (
        <div>词书词表新增：{plan.deckWordAdds.map((w) => `+${w.added}`).join("、")} 词</div>
      )}
      <label className="mt-2 flex items-center gap-2">
        <input
          type="checkbox"
          checked={useFileSettings}
          onChange={(e) => onToggleUseFileSettings(e.target.checked)}
          aria-label="使用文件中的学习设置"
        />
        使用文件中的学习设置（默认保留本地设置）
      </label>
    </div>
  );
}
