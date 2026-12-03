// @vitest-environment jsdom
/** S6.7（FIX-Q1）：ChatRoomPage 组件测试（jsdom + RTL）。
 *
 * 覆盖：SSE 流式增量渲染 → 完成后落为助手消息并自动挂载纠错卡；空输入不发送。
 * 聊天/纠错接口全部 mock（网络层不参与），录音/语音模块 mock 为空实现。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const streamMock = vi.hoisted(() => ({ calls: [] as unknown[] }));
const correctMock = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("../../lib/chat-api", () => ({
  streamChat: vi.fn(async (_payload: unknown, _signal: AbortSignal, handlers: {
    onMeta?: (id: string) => void;
    onRefs?: (hits: unknown[]) => void;
    onDelta?: (delta: string) => void;
    onError?: (msg: string) => void;
    onDone?: (text: string) => void;
  }) => {
    streamMock.calls.push(_payload);
    handlers.onMeta?.("conv-1");
    handlers.onRefs?.([]);
    handlers.onDelta?.("Hello");
    handlers.onDelta?.(" there");
    handlers.onDone?.("Hello there");
  }),
  correctChat: vi.fn(async (text: string) => {
    correctMock.calls.push(text);
    return [
      {
        type: "语法",
        original: "I want to talking",
        suggestion: "I want to talk",
        explanation: "want to 后接动词原形",
      },
    ];
  }),
  getConversation: vi.fn(async () => ({ conversation: {}, messages: [] })),
  listConversations: vi.fn(async () => []),
  getResources: vi.fn(async () => ({ llm_configured: true, asr_ready: true, tts_ready: false })),
  getTtsSettings: vi.fn(async () => ({ voice: "en-US-AriaNeural", rate: 1 })),
  synthesizeSpeech: vi.fn(async () => new Blob([])),
  transcribeAudio: vi.fn(async () => "hello"),
}));

vi.mock("../../lib/voice", () => ({
  cancelRecording: vi.fn(),
  msToClock: vi.fn((ms: number) => String(ms)),
  playSpeech: vi.fn(async () => undefined),
  recordingElapsedMs: vi.fn(() => 0),
  startRecording: vi.fn(async () => ({ ok: false, error: "no mic" })),
  stopRecording: vi.fn(async () => null),
  stopSpeech: vi.fn(),
}));

vi.mock("../../lib/inbox", () => ({
  addToInbox: vi.fn(async () => ({ existed: false })),
  chatSource: vi.fn((scene: string) => `对话 · ${scene}`),
}));

import ChatRoomPage from "../ChatRoomPage";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/chat/daily"]}>
      <Routes>
        <Route path="/chat/:scene" element={<ChatRoomPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("ChatRoomPage 流式与纠错（S6.7 组件测试）", () => {
  beforeEach(() => {
    streamMock.calls.length = 0;
    correctMock.calls.length = 0;
  });

  it("发送消息后流式显示增量，完成后渲染助手完整回复", async () => {
    renderPage();
    const box = await screen.findByPlaceholderText(/输入英文，回车发送/);
    fireEvent.change(box, { target: { value: "I want to talking about my school." } });
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));

    expect(await screen.findByText("Hello there")).toBeInTheDocument();
    expect(streamMock.calls).toHaveLength(1);
    expect(screen.getByText("I want to talking about my school.")).toBeInTheDocument();
  });

  it("回复完成后自动挂载纠错卡（显示建议与说明）", async () => {
    renderPage();
    const box = await screen.findByPlaceholderText(/输入英文，回车发送/);
    fireEvent.change(box, { target: { value: "I want to talking." } });
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));

    expect(await screen.findByText("Hello there")).toBeInTheDocument();
    // 纠错卡片默认折叠：标题含「★ 纠错 1 处」，展开后显示建议
    const toggle = await screen.findByRole("button", { name: /★ 纠错 1 处/ });
    fireEvent.click(toggle);
    expect(await screen.findByText(/→ I want to talk/)).toBeInTheDocument();
    expect(screen.getByText("want to 后接动词原形")).toBeInTheDocument();
    expect(correctMock.calls).toContain("Hello there");
  });

  it("空输入时发送按钮禁用（不发起请求）", async () => {
    renderPage();
    const send = await screen.findByRole("button", { name: /发送/ });
    expect(send).toBeDisabled();
    fireEvent.click(send);
    await waitFor(() => expect(streamMock.calls).toHaveLength(0));
  });
});
