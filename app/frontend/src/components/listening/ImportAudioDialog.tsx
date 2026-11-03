import { useState } from "react";
import Modal from "../Modal";
import { SOURCE_LABELS, SOURCE_ORDER } from "../../lib/listening-api";

interface ImportAudioDialogProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onImport: (file: File, meta: { title?: string; sourceTag?: string; tags?: string[] }) => Promise<void>;
}

/** 导入音频（蓝图 §5.1：上传复制入库） */
export default function ImportAudioDialog({ open, busy, onClose, onImport }: ImportAudioDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [sourceTag, setSourceTag] = useState("other");
  const [tags, setTags] = useState("");
  const [error, setError] = useState("");

  const reset = () => {
    setFile(null);
    setTitle("");
    setSourceTag("other");
    setTags("");
    setError("");
  };

  const submit = async () => {
    if (!file) {
      setError("请选择音频文件（mp3/wav/m4a/flac）");
      return;
    }
    setError("");
    try {
      await onImport(file, {
        title: title.trim() || undefined,
        sourceTag,
        tags: tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
      });
      reset();
      onClose();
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
      title="导入音频"
      footer={
        <>
          <button type="button" onClick={() => { reset(); onClose(); }} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || !file}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            导入
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <input
          type="file"
          accept=".mp3,.wav,.m4a,.flac,.ogg"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="w-full rounded-btn border border-border bg-bg px-3 py-2 text-sm"
        />
        <label className="block text-sm">
          标题（可选）
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="默认取文件名"
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5"
          />
        </label>
        <label className="block text-sm">
          来源
          <select
            value={sourceTag}
            onChange={(e) => setSourceTag(e.target.value)}
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5"
          >
            {SOURCE_ORDER.map((tag) => (
              <option key={tag} value={tag}>
                {SOURCE_LABELS[tag]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          标签（逗号分隔，可选）
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="真题, 2024-12"
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5"
          />
        </label>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
