export interface HealthResponse {
  ok: boolean;
  app: string;
  version: string;
  time: string;
}

/** 后端健康检查（计划 T0.2：顶栏状态点数据源） */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health", { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`health check failed: ${res.status}`);
  }
  return (await res.json()) as HealthResponse;
}
