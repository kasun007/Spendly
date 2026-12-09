import { ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { importReceiptFiles, importReceiptPaths } from "@/lib/import-receipts";


/**
 * Dropping files anywhere opens the scanner upload queue (design-spec §6).
 * Inside Tauri we use the webview's native drag-drop event (gives real file paths);
 * in a plain browser we fall back to HTML5 drag events.
 * Import itself arrives with the Rust pipeline in M3.
 */
export function GlobalDropzone() {
  const [over, setOver] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    // Paste (Ctrl/⌘ V) an image or PDF anywhere, unless typing in a field.
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      navigate("/scanner");
      void importReceiptFiles(files);
    };
    window.addEventListener("paste", onPaste);
    const stopPaste = () => window.removeEventListener("paste", onPaste);

    if ("__TAURI_INTERNALS__" in window) {
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
        getCurrentWebview()
          .onDragDropEvent((event) => {
            const p = event.payload;
            if (p.type === "enter" || p.type === "over") setOver(true);
            else if (p.type === "leave") setOver(false);
            else if (p.type === "drop") {
              setOver(false);
              navigate("/scanner");
              void importReceiptPaths(p.paths);
            }
          })
          .then((u) => {
            if (cancelled) u();
            else unlisten = u;
          }),
      );
      return () => {
        cancelled = true;
        unlisten?.();
        stopPaste();
      };
    }

    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const overFn = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      navigate("/scanner");
      void importReceiptFiles(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overFn);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overFn);
      window.removeEventListener("drop", drop);
      stopPaste();
    };
  }, [navigate]);

  if (!over) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-[rgba(10,10,12,.42)] p-8">
      <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-brand bg-card px-16 py-12 text-center shadow-[0_24px_64px_rgba(0,0,0,.28)]">
        <ScanLine className="size-11 text-brand" strokeWidth={1.4} />
        <div className="text-[15px] font-semibold">Drop to scan receipts</div>
        <div className="text-[13px] text-muted-foreground">JPG, PNG, WEBP or PDF</div>
      </div>
    </div>
  );
}
