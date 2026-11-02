import { useEffect, useState } from "react";
import { fetchHealth } from "../api/api";

export type BackendStatus = "online" | "offline" | "connecting";

export interface HealthState {
  status: BackendStatus;
  version?: string;
}

const POLL_MS = 5000;

/** /api/health 轮询（计划 T0.2），顶栏状态点数据源 */
export function useHealth(): HealthState {
  const [state, setState] = useState<HealthState>({ status: "connecting" });

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;

    const tick = async (): Promise<void> => {
      try {
        const health = await fetchHealth();
        if (alive) {
          setState({ status: health.ok ? "online" : "offline", version: health.version });
        }
      } catch {
        if (alive) setState({ status: "offline" });
      } finally {
        if (alive) timer = window.setTimeout(() => void tick(), POLL_MS);
      }
    };

    void tick();
    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return state;
}
