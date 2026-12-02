/** S6：文件保存（浏览器下载 / Android 原生写入 + 分享）。
 *
 * - 浏览器：anchor download（PC、手机浏览器）；
 * - 原生（Capacitor）：优先写「文档」目录，失败回退缓存目录；随后调用系统分享面板让用户保存/发送；
 *   WebView 内 anchor download 通常无效，故必须走原生路径。
 */
import { Capacitor } from "@capacitor/core";

export interface SaveResult {
  native: boolean;
  filename: string;
  /** 原生端最终文件 URI（分享/定位用） */
  uri?: string;
}

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(blob);
  });
}

/** S6.5：Blob → base64（Filesystem 写入 / 本地素材音频需要共享，导出供 materials-local 复用） */
export function blobToBase64(blob: Blob): Promise<string> {
  return readBase64(blob);
}

async function nativeSave(blob: Blob, filename: string): Promise<SaveResult> {
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  // 不传 encoding → 以 base64 二进制写入
  const data = await readBase64(blob);
  let uri = "";
  try {
    const written = await Filesystem.writeFile({
      path: filename,
      data,
      directory: Directory.Documents,
      recursive: true,
    });
    uri = written.uri;
  } catch {
    // 文档目录不可写（Android 版本/权限差异）→ 回退缓存目录
    const written = await Filesystem.writeFile({
      path: filename,
      data,
      directory: Directory.Cache,
      recursive: true,
    });
    uri = written.uri;
  }
  try {
    await Share.share({ title: filename, url: uri, dialogTitle: "保存或分享文件" });
  } catch {
    /* 用户取消分享：文件已写入，URI 返回给调用方可提示 */
  }
  return { native: true, filename, uri };
}

export async function saveBlob(blob: Blob, filename: string): Promise<SaveResult> {
  if (Capacitor.isNativePlatform()) {
    return nativeSave(blob, filename);
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { native: false, filename };
}
