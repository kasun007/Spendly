import { useHotkey } from "@/hooks/use-hotkeys";
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ToggleGroup } from "radix-ui";
import { Button } from "@/components/ui/button";
import type { BBox, ReceiptReview } from "@/lib/types";
import { cn } from "@/lib/utils";

const ZOOM_MIN = 50;
const ZOOM_MAX = 200;
const ZOOM_STEP = 25;

const segItem =
  "h-[26px] rounded-[7px] px-2.5 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:shadow-[0_1px_2px_rgba(0,0,0,.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

export interface HighlightBox {
  key: string;
  bbox: BBox;
}

/**
 * Left half of receipt review (design-spec §4.3): original/enhanced image, zoom, rotate,
 * and OCR bounding boxes. The box matching the focused or hovered field is highlighted.
 */
export function DocumentViewer({
  image,
  boxes,
  highlight,
}: {
  image: ReceiptReview["image"];
  boxes: HighlightBox[];
  highlight: string | null;
}) {
  const [variant, setVariant] = useState<"original" | "enhanced">("enhanced");
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [page, setPage] = useState(1);
  const canvasRef = useRef<HTMLDivElement>(null);
  const active = boxes.find((b) => b.key === highlight);

  // Keep the highlighted line in view when the user moves between fields.
  useEffect(() => {
    if (!active) return;
    canvasRef.current?.querySelector<HTMLElement>(`[data-box="${CSS.escape(active.key)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [active]);

  // Keyboard: + / - zoom, 0 resets, R rotates (ignored while typing in a field).
  const zoomIn = () => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP));
  const zoomOut = () => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP));
  useHotkey("=", zoomIn);
  useHotkey("+", zoomIn);
  useHotkey("-", zoomOut);
  useHotkey("0", () => setZoom(100));
  useHotkey("r", () => setRotation((r) => (r + 90) % 360));

  const scale = zoom / 100;
  const sideways = rotation % 180 !== 0;
  const w = image.width * scale;
  const h = image.height * scale;

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b px-4">
        <ToggleGroup.Root
          type="single"
          value={variant}
          onValueChange={(v) => v && setVariant(v as typeof variant)}
          aria-label="Image version"
          className="inline-flex items-center gap-0.5 rounded-[9px] bg-muted p-[3px]"
        >
          <ToggleGroup.Item value="original" className={segItem}>
            Original
          </ToggleGroup.Item>
          <ToggleGroup.Item value="enhanced" className={segItem}>
            Enhanced
          </ToggleGroup.Item>
        </ToggleGroup.Root>

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Zoom out"
            disabled={zoom <= ZOOM_MIN}
            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
          >
            <Minus className="size-3.5" />
          </Button>
          <button
            type="button"
            onClick={() => setZoom(100)}
            className="w-12 rounded-md py-1 text-center text-xs num hover:bg-muted"
            aria-label="Reset zoom to 100%"
          >
            {zoom}%
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Zoom in"
            disabled={zoom >= ZOOM_MAX}
            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>

        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setRotation((r) => (r + 90) % 360)}>
          <RotateCw className="size-3.5" /> Rotate
        </Button>

        <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          <Button variant="ghost" size="icon" className="size-7" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="num">
            Page {page} of {image.pages}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Next page"
            disabled={page >= image.pages}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>

      <div ref={canvasRef} className="flex-1 overflow-auto">
        <div
          className="grid min-h-full min-w-full place-items-center p-8"
          style={{ width: sideways ? h + 64 : undefined, height: sideways ? w + 64 : undefined }}
        >
          <div
            className="relative shrink-0 shadow-[0_1px_3px_rgba(0,0,0,.12),0_8px_24px_rgba(0,0,0,.08)] transition-transform duration-200 motion-reduce:transition-none"
            style={{ width: w, height: h, transform: `rotate(${rotation}deg)` }}
          >
            <img
              src={variant === "original" ? image.original : image.enhanced}
              alt={`Receipt, ${variant} version`}
              width={w}
              height={h}
              draggable={false}
              className="block size-full select-none"
            />
            {boxes.map((b) => {
              const on = b.key === highlight;
              return (
                <div
                  key={b.key}
                  data-box={b.key}
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute rounded-[3px] transition-colors motion-reduce:transition-none",
                    on ? "bg-brand/15 ring-[1.5px] ring-brand" : "ring-1 ring-brand/0",
                  )}
                  style={{
                    left: b.bbox.x * scale,
                    top: b.bbox.y * scale,
                    width: b.bbox.w * scale,
                    height: b.bbox.h * scale,
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
