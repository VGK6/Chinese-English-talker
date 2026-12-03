// @vitest-environment jsdom
/** S6.7（FIX-Q1）：StudyPage 三环节状态机组件测试（jsdom + RTL）。
 *
 * 覆盖：阶段①看词→评分 → 阶段②听写 → 阶段③中译英 → 统一结算（写日志/错题本）；
 * 数据层已被 store（lib/studyStore）收敛，这里 mock 队列与词典/发音，验证页面编排与结算副作用。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Deck } from "@contracts";
import { db } from "../../lib/db";
import { newCardRow } from "../../lib/srs";
import { listWrongWords } from "../../lib/wrongbook";

vi.mock("../../lib/dict", () => ({
  findWordRecord: vi.fn(async () => null),
}));

vi.mock("../../lib/speaker", () => ({
  initSpeech: vi.fn(),
  speak: vi.fn(() => true),
  speechSupported: vi.fn(() => true),
  englishVoiceReady: vi.fn(() => true),
  voiceAvailable: vi.fn(() => true),
  stopSpeaking: vi.fn(),
  speakSequential: vi.fn(),
}));

vi.mock("../../lib/decks", () => ({
  toggleFavorite: vi.fn(async () => undefined),
}));

const queueMock = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("../../lib/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/settings")>();
  return {
    ...actual,
    getStudyQueue: vi.fn(async () => queueMock.current),
    saveStudyQueue: vi.fn(async () => undefined),
  };
});

import StudyPage from "../StudyPage";

const CARD_KEY = "apple@cet4";

function makeQueue() {
  return {
    items: [{ cardKey: CARD_KEY, isNew: false }],
    decks: ["cet4"],
    retried: [],
    skipped: [],
    createdAt: new Date().toISOString(),
    stageDone: {},
  };
}

async function resetDb() {
  await Promise.all([db.cards.clear(), db.reviewLogs.clear(), db.wrongWords.clear(), db.decks.clear()]);
}

async function seedCard() {
  await resetDb();
  await db.decks.put({ id: "cet4", name: "CET4", type: "builtin", words: [] } as Deck);
  await db.cards.put(newCardRow(CARD_KEY, "cet4", "apple"));
}

function renderPage() {
  return render(
    <MemoryRouter>
      <StudyPage />
    </MemoryRouter>
  );
}

describe("StudyPage 三环节（S6.7 组件测试）", () => {
  beforeEach(async () => {
    queueMock.current = makeQueue();
    await seedCard();
  });

  it("阶段①：显示目标词；点『显示释义』出现 1~4 评分按钮", async () => {
    renderPage();
    expect(await screen.findByText("apple")).toBeInTheDocument();
    expect(screen.getByText("①翻译")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "显示释义（空格）" }));
    expect(screen.getByRole("button", { name: "3 记得" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "4 熟练" })).toBeInTheDocument();
  });

  it("评分后进入阶段②（听写）：显示输入框与“听到什么就写什么”", async () => {
    renderPage();
    await screen.findByText("apple");
    fireEvent.click(screen.getByRole("button", { name: "显示释义（空格）" }));
    fireEvent.click(screen.getByRole("button", { name: "3 记得" }));

    await waitFor(() => expect(screen.getByPlaceholderText("输入英文单词，回车提交")).toBeInTheDocument());
    expect(screen.getByText(/听到什么就写什么/)).toBeInTheDocument();
    expect(screen.getByText("②听写")).toBeInTheDocument();
  });

  it("阶段②答错显示 ✗ 错误；继续后进入阶段③（中译英）", async () => {
    renderPage();
    await screen.findByText("apple");
    fireEvent.click(screen.getByRole("button", { name: "显示释义（空格）" }));
    fireEvent.click(screen.getByRole("button", { name: "3 记得" }));

    const input = await screen.findByPlaceholderText("输入英文单词，回车提交");
    fireEvent.change(input, { target: { value: "aple" } });
    fireEvent.click(screen.getByRole("button", { name: "提交" }));

    expect(await screen.findByText(/✗ 错误 · r₂=0/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /继续（回车）/ }));

    await waitFor(() => expect(screen.getByText(/看释义写出英文单词/)).toBeInTheDocument());
    expect(screen.getByText("③中译英")).toBeInTheDocument();
  });

  it("三环节完成后统一结算：写复习日志 + 错题本，并显示完成页", async () => {
    renderPage();
    await screen.findByText("apple");
    // 阶段①：记得（r1=3）
    fireEvent.click(screen.getByRole("button", { name: "显示释义（空格）" }));
    fireEvent.click(screen.getByRole("button", { name: "3 记得" }));
    // 阶段②：答错（r2=0 → 进错题本）
    const stage2Input = await screen.findByPlaceholderText("输入英文单词，回车提交");
    fireEvent.change(stage2Input, { target: { value: "aple" } });
    fireEvent.click(screen.getByRole("button", { name: "提交" }));
    await screen.findByText(/✗ 错误/);
    fireEvent.click(screen.getByRole("button", { name: /继续（回车）/ }));
    // 阶段③：答对（r3=4）
    const stage3Input = await screen.findByPlaceholderText("输入英文单词，回车提交");
    fireEvent.change(stage3Input, { target: { value: "apple" } });
    fireEvent.click(screen.getByRole("button", { name: "提交" }));
    await screen.findByText(/✓ 正确 · r₃=4/);
    fireEvent.click(screen.getByRole("button", { name: /继续（回车）/ }));

    expect(await screen.findByText("今日任务完成")).toBeInTheDocument();
    expect(screen.getByText(/新错词 1 个/)).toBeInTheDocument();

    const logs = await db.reviewLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].cardKey).toBe(CARD_KEY);
    // 加权：r1=3(权重3) r2=0(权重4) r3=4(权重3) → (9+0+12)/10 = 2.1 → 2
    expect(logs[0].rating).toBe("hard");

    const wrong = await listWrongWords();
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toMatchObject({ word: "apple", deck: "cet4", wrongCount: 1 });

    const settled = await db.cards.get(CARD_KEY);
    expect(settled?.reps).toBe(1);
  });

  it("没有学习队列时直接进入完成页", async () => {
    queueMock.current = null;
    renderPage();
    expect(await screen.findByText("今日任务完成")).toBeInTheDocument();
    expect(screen.getByText(/本轮复习 0 词/)).toBeInTheDocument();
  });
});
