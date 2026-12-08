import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { isTauri } from "./mobile";

/**
 * Save an export. In the desktop app it goes to the Downloads folder via Rust (blob downloads
 * don't work reliably in the webview) and the toast offers "Show in folder"; in a browser it's a
 * normal download.
 */
export async function saveFile(fileName: string, data: string | Uint8Array, mime: string, summary?: string): Promise<void> {
  // Excel needs a byte-order mark to read UTF-8 CSV; nothing else should get one.
  const bom = mime.startsWith("text/csv") && typeof data === "string" && !data.startsWith("\uFEFF") ? "\uFEFF" : "";
  const bytes = typeof data === "string" ? new TextEncoder().encode(bom + data) : data;
  if (!isTauri()) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Exported ${fileName}`, { description: summary });
    return;
  }
  try {
    const path = await invoke<string>("save_export", { fileName, base64: toBase64(bytes) });
    toast(`Saved to Downloads`, {
      description: summary ? `${path.split(/[\\/]/).pop()} · ${summary}` : path.split(/[\\/]/).pop(),
      action: { label: "Show in folder", onClick: () => void invoke("reveal_export", { path }) },
    });
  } catch (e) {
    toast.error("Couldn't save the export.", { description: String(e) });
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
