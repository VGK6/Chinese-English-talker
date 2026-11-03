import { useState } from "react";
import Modal from "../Modal";

interface ImportPackageDialogProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onImport: (file: File) => Promise<{ imported: string[]; skipped: string[]; errors: string[]; total: number }>;
}

/** 导入素材包（zip，蓝图 §5.1） */
export default function ImportPackageDialog({ open, busy, onClose, onImport }: ImportPackageDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ imported: string[]; skipped: string[]; errors: string[]; total: number } | null>(null);
  const [error, setError] = useState("");

  const reset = () => {
    setFile(null);
    setResult(null);
    setError("");
  };

  const submit = async () => {
    if (!file) {
      setError("请选择素材包 zip 文件");
      return;
    }
    setError("");
    try {
      const res = await onImport(file);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="导入素材包"
      footer={
        <>
          <button type="button" onClick={() => { reset(); onClose(); }} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            关闭
          </button>
          {!result && (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy || !file}
              className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
            >
              导入
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <input
          type="file"
          accept=".zip,application/zip"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="w-full rounded-btn border border-border bg-bg px-3 py-2 text-sm"
        />
        {result && (
          <div className="space-y-1 rounded-btn bg-bg p-3 text-xs leading-relaxed">
            <div>素材包共 {result.total} 个素材</div>
            <div>导入成功 {result.imported.length} 个 · 已存在跳过 {result.skipped.length} 个</div>
            {result.errors.length > 0 && <div className="text-danger">错误：{result.errors.join("；")}</div>}
          </div>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
