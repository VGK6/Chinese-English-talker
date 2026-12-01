import { describe, expect, it } from "vitest";
import { apiUrl, joinApiUrl } from "../api-base";

describe("S6 API 地址（手机连接 PC）", () => {
  it("joinApiUrl：空 base = 原样；带 base 拼接并去重斜杠", () => {
    expect(joinApiUrl("", "/api/health")).toBe("/api/health");
    expect(joinApiUrl("http://192.168.1.23:8000", "/api/health")).toBe("http://192.168.1.23:8000/api/health");
    expect(joinApiUrl("http://192.168.1.23:8000/", "api/health")).toBe("http://192.168.1.23:8000/api/health");
    expect(joinApiUrl("  http://pc:8000/  ", "/api/tts")).toBe("http://pc:8000/api/tts");
  });

  it("绝对 URL 不被改写", () => {
    expect(joinApiUrl("http://pc:8000", "https://example.com/api/x")).toBe("https://example.com/api/x");
    expect(apiUrl("https://example.com/x")).toBe("https://example.com/x");
  });

  it("apiUrl：非 /api 路径不拼接（node 环境无 localStorage → 同源）", () => {
    expect(apiUrl("/words")).toBe("/words");
    expect(apiUrl("/api/health")).toBe("/api/health");
  });
});
