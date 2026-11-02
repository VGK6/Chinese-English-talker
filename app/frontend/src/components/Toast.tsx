import { useEffect, useState } from "react";

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

/** 轻量 Toast：各处调用 toast("消息")，由 AppShell 挂载的 <Toaster/> 展示 */
export function toast(message: string): void {
  listeners.forEach((listener) => listener(message));
}

export function Toaster() {
  const [current, setCurrent] = useState<{ id: number; message: string } | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const listener: Listener = (message) => {
      setCurrent({ id: Date.now(), message });
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setCurrent(null), 2600);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!current) return null;
  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-btn bg-text/90 px-4 py-2 text-sm text-surface shadow-lg md:bottom-8">
      {current.message}
    </div>
  );
}
