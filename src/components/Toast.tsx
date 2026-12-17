import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

type ToastKind = "ok" | "error";
type ToastItem = { id: number; message: string; kind: ToastKind };

const ToastCtx = createContext<(message: string, kind?: ToastKind) => void>(() => {});

export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timer = useRef<number | null>(null);
  const seq = useRef(0);

  const show = useCallback((message: string, kind: ToastKind = "ok") => {
    if (timer.current) window.clearTimeout(timer.current);
    seq.current += 1;
    const item = { id: seq.current, message, kind };
    setToast(item);
    timer.current = window.setTimeout(() => {
      setToast((cur) => (cur && cur.id === item.id ? null : cur));
    }, kind === "error" ? 3200 : 2200);
  }, []);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
          {toast.message}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
