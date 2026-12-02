import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../native", () => ({ isNativeApp: () => false, __resetNativeCache: () => undefined }));

import {
  apiAuthHeaders,
  getApiToken,
  installApiRewrite,
  setApiBase,
  setApiToken,
  withToken,
} from "../api-base";
import { api } from "../listening-api";

const TOKEN = "0123456789abcdef0123456789abcdef";

function stubStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const stub = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  vi.stubGlobal("localStorage", stub);
  return stub;
}

describe("S6.6 访问令牌（前端）", () => {
  beforeEach(() => {
    stubStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getApiToken/setApiToken：读写并去空格；空值清除", () => {
    expect(getApiToken()).toBe("");
    setApiToken(`  ${TOKEN}  `);
    expect(getApiToken()).toBe(TOKEN);
    setApiToken("");
    expect(getApiToken()).toBe("");
  });

  it("apiAuthHeaders：无令牌不加头，有令牌加 X-Auth-Token 且保留原有头", () => {
    expect(apiAuthHeaders().has("X-Auth-Token")).toBe(false);
    setApiToken(TOKEN);
    const headers = apiAuthHeaders({ "Content-Type": "application/json" });
    expect(headers.get("X-Auth-Token")).toBe(TOKEN);
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("withToken：无令牌不改 URL；有令牌追加 ?token=；已有查询用 &；已有 token 不重复", () => {
    const url = "http://pc:8000/api/materials/m1/audio";
    expect(withToken(url)).toBe(url);
    setApiToken(TOKEN);
    expect(withToken(url)).toBe(`${url}?token=${TOKEN}`);
    expect(withToken(`${url}?x=1`)).toBe(`${url}?x=1&token=${TOKEN}`);
    expect(withToken(`${url}?token=other`)).toBe(`${url}?token=other`);
  });

  it("听写/精听音频 URL 携带令牌（<audio> 无法自定义头）", () => {
    expect(api.materialAudioUrl("m1")).toBe("/api/materials/m1/audio");
    setApiToken(TOKEN);
    expect(api.materialAudioUrl("m1")).toBe(`/api/materials/m1/audio?token=${TOKEN}`);
    expect(api.clipAudioUrl("c1")).toBe(`/api/clips/c1/audio?token=${TOKEN}`);
  });

  it("installApiRewrite：/api 请求自动带令牌（相对与 apiBase 绝对地址都要覆盖）", async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    const fakeFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init?.headers ?? undefined) });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("window", { fetch: fakeFetch });
    stubStorage({ apiToken: TOKEN, apiBase: "http://192.168.1.23:8000" });
    installApiRewrite();

    const win = window as unknown as { fetch: typeof fetch };
    await win.fetch("/api/health");
    expect(calls[0].url).toBe("http://192.168.1.23:8000/api/health");
    expect(calls[0].headers.get("X-Auth-Token")).toBe(TOKEN);

    await win.fetch("http://192.168.1.23:8000/api/materials");
    expect(calls[1].url).toBe("http://192.168.1.23:8000/api/materials");
    expect(calls[1].headers.get("X-Auth-Token")).toBe(TOKEN);

    // 非 API 路径不改写、不加头
    await win.fetch("/icons/icon-192.png");
    expect(calls[2].url).toBe("/icons/icon-192.png");
    expect(calls[2].headers.has("X-Auth-Token")).toBe(false);

    // 未配置令牌时不加头
    setApiToken("");
    setApiBase("");
    await win.fetch("/api/health");
    expect(calls[3].url).toBe("/api/health");
    expect(calls[3].headers.has("X-Auth-Token")).toBe(false);
  });
});
