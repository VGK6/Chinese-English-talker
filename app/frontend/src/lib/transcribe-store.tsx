import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "./listening-api";

/** 全局转写任务状态（FIX-04/T03-04：切页/刷新后进度仍可见、不可重复启动） */
export interface TranscribeEntry {
  materialId: string;
  taskId: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number;
  error?: string;
}

interface TranscribeStoreValue {
  tasks: Record<string, TranscribeEntry>;
  /** 任务完成（done/error/cancelled）计数：页面可据此刷新素材列表 */
  version: number;
  start: (materialId: string) => Promise<void>;
  cancel: (materialId: string) => Promise<void>;
}

const STORAGE_KEY = "cet-transcribe-tasks";
const POLL_MS = 800;

const TranscribeContext = createContext<TranscribeStoreValue | null>(null);

function loadStored(): Record<string, TranscribeEntry> {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TranscribeEntry>;
    if (!parsed || typeof parsed !== "object") return {};
    // T1.5-9e：仅保留进行中的任务；上次会话遗留的 done/error 条目丢弃，避免重复 toast
    const out: Record<string, TranscribeEntry> = {};
    for (const [materialId, entry] of Object.entries(parsed)) {
      if (entry && entry.status === "running" && typeof entry.taskId === "string") out[materialId] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

function saveStored(tasks: Record<string, TranscribeEntry>): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    /* noop */
  }
}

export function TranscribeTasksProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Record<string, TranscribeEntry>>(loadStored);
  const [version, setVersion] = useState(0);
  const tasksRef = useRef(tasks);

  useEffect(() => {
    tasksRef.current = tasks;
    saveStored(tasks);
  }, [tasks]);

  const pollOnce = useCallback(async () => {
    const running = Object.values(tasksRef.current).filter((entry) => entry.status === "running");
    for (const entry of running) {
      try {
        const task = await api.transcribeTask(entry.taskId);
        if (task.status !== "running") {
          setTasks((prev) => ({
            ...prev,
            [entry.materialId]: { ...entry, status: task.status as TranscribeEntry["status"], progress: task.progress, error: task.error },
          }));
          setVersion((v) => v + 1);
        } else if (task.progress !== entry.progress) {
          setTasks((prev) => ({ ...prev, [entry.materialId]: { ...entry, progress: task.progress } }));
        }
      } catch {
        // 服务重启导致任务丢失：标记错误并允许重试
        setTasks((prev) => ({
          ...prev,
          [entry.materialId]: { ...entry, status: "error", error: "任务丢失（后端已重启）" },
        }));
        setVersion((v) => v + 1);
      }
    }
  }, []);

  useEffect(() => {
    const hasRunning = Object.values(tasks).some((entry) => entry.status === "running");
    if (!hasRunning) return;
    const timer = window.setInterval(() => void pollOnce(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [tasks, pollOnce]);

  const start = useCallback(async (materialId: string) => {
    const existing = tasksRef.current[materialId];
    if (existing?.status === "running") return;
    const { taskId } = await api.startTranscribe(materialId);
    setTasks((prev) => ({
      ...prev,
      [materialId]: { materialId, taskId, status: "running", progress: 0 },
    }));
  }, []);

  const cancel = useCallback(async (materialId: string) => {
    const entry = tasksRef.current[materialId];
    if (!entry || entry.status !== "running") return;
    try {
      await api.cancelTranscribe(entry.taskId);
    } catch {
      /* noop */
    }
  }, []);

  const value: TranscribeStoreValue = { tasks, version, start, cancel };
  return <TranscribeContext.Provider value={value}>{children}</TranscribeContext.Provider>;
}

export function useTranscribeTasks(): TranscribeStoreValue {
  const ctx = useContext(TranscribeContext);
  if (!ctx) throw new Error("useTranscribeTasks must be used within TranscribeTasksProvider");
  return ctx;
}
