// @vitest-environment jsdom
/** S6.7（FIX-Q1）：导入预览面板组件测试（SettingsPage 抽出；S5-03 字段判定）。
 *
 * 覆盖：合并统计渲染、旧版文件（无 wrongWords）提示、勾选「使用文件中的学习设置」回调。
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExportFile, MergePlan } from "../../lib/merge";
import type { ImportPreview } from "../../lib/settingsStore";
import ImportPreviewPanel from "../settings/ImportPreviewPanel";

function makeFile(wrongWords?: unknown[]): ExportFile {
  return {
    format: "chinese-english-talker-export",
    version: "0.2.0",
    exportedAt: "2026-12-02T10:00:00.000Z",
    source: { device: "pc", appVersion: "0.7.2" },
    decks: [],
    cards: [],
    logs: [],
    wrongWords: wrongWords as never,
    settings: { dailyNewTarget: 20, dailyReviewLimit: 100, studyMode: "flashcard" },
  } as unknown as ExportFile;
}

function makePlan(): MergePlan {
  return {
    newLogCount: 12,
    duplicateLogCount: 3,
    newCardKeys: ["a@cet4", "b@cet4"],
    createdDeckIds: ["custom-1"],
    newWrongWordCount: 4,
    deckWordAdds: [{ deckId: "custom-1", added: 5 }],
  } as unknown as MergePlan;
}

function makeData(wrongWords?: unknown[]): ImportPreview {
  return { file: makeFile(wrongWords), plan: makePlan(), fileName: "learning-export-2026-12-02.json" };
}

describe("ImportPreviewPanel（S6.7）", () => {
  it("渲染来源/时间/版本与合并统计", () => {
    render(<ImportPreviewPanel data={makeData([])} useFileSettings={false} onToggleUseFileSettings={() => undefined} />);
    expect(screen.getByText(/来源：PC/)).toBeInTheDocument();
    expect(screen.getByText(/文件版本 0\.2\.0/)).toBeInTheDocument();
    expect(screen.getByText(/新增日志 12 条 · 重复跳过 3 条/)).toBeInTheDocument();
    expect(screen.getByText(/补建卡片 2 张 · 新建自定义词书 1 本 · 错题本新增 4 条/)).toBeInTheDocument();
    expect(screen.getByText(/词书词表新增：\+5 词/)).toBeInTheDocument();
  });

  it("含 wrongWords 数组时不显示旧版提示（S5-03 按字段判定）", () => {
    render(<ImportPreviewPanel data={makeData([{ word: "apple" }])} useFileSettings={false} onToggleUseFileSettings={() => undefined} />);
    expect(screen.queryByText(/旧版文件/)).not.toBeInTheDocument();
  });

  it("无 wrongWords 字段时提示旧版文件，并保留新增日志统计", () => {
    const legacyFile = makeFile(undefined);
    render(
      <ImportPreviewPanel
        data={{ file: legacyFile, plan: makePlan(), fileName: "old.json" }}
        useFileSettings={false}
        onToggleUseFileSettings={() => undefined}
      />
    );
    expect(screen.getByText(/旧版文件（不含错题本）/)).toBeInTheDocument();
    expect(screen.getByText(/新增日志 12 条/)).toBeInTheDocument();
  });

  it("勾选『使用文件中的学习设置』触发回调", () => {
    const onToggle = vi.fn();
    render(<ImportPreviewPanel data={makeData([])} useFileSettings={false} onToggleUseFileSettings={onToggle} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "使用文件中的学习设置" }));
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});
