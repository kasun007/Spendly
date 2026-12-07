import { Check, ChevronLeft, ChevronRight, FileQuestion } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { EmptyState, ErrorState } from "@/components/common";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useHotkey } from "@/hooks/use-hotkeys";
import { isApiError } from "@/lib/api";
import { useReceiptReview } from "@/lib/queries";
import type { PipelineStep, ReceiptReview } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DocumentViewer, type HighlightBox } from "./document-viewer";
import { ReviewForm } from "./review-form";

const STEP_LABEL: Record<PipelineStep, string> = {
  upload: "Upload",
  enhance: "Enhance",
  ocr: "OCR",
  ai: "AI extraction",
  review: "Review",
};

export function ReviewPage() {
  const { receiptId = "" } = useParams();
  const { data, error, isPending, refetch } = useReceiptReview(receiptId);

  if (error) {
    const notFound = isApiError(error) && error.code === "NOT_FOUND";
    return (
      <div className="mx-auto max-w-[760px] px-7 pt-10">
        {notFound ? (
          <div className="rounded-xl border bg-card">
            <EmptyState
              icon={FileQuestion}
              title={error.message}
              body={error.hint ?? "Pick another receipt from the queue."}
              actions={
                <Button asChild variant="outline">
                  <Link to="/scanner">Back to Receipt Scanner</Link>
                </Button>
              }
            />
          </div>
        ) : (
          <ErrorState error={error} onRetry={() => refetch()} />
        )}
      </div>
    );
  }

  if (isPending) return <ReviewSkeleton />;
  return <ReviewLoaded key={data.id} review={data} />;
}

function ReviewLoaded({ review }: { review: ReceiptReview }) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const navigate = useNavigate();

  const boxes = useMemo<HighlightBox[]>(() => {
    const out: HighlightBox[] = [];
    const add = (key: string, bbox?: HighlightBox["bbox"]) => bbox && out.push({ key, bbox });
    const f = review.fields;
    add("vendor", f.vendor.bbox);
    add("receiptNumber", f.receiptNumber.bbox);
    add("date", f.date.bbox);
    add("time", f.time.bbox);
    add("paymentMethod", f.paymentMethod.bbox);
    add("vat", f.vat.bbox);
    add("subtotal", review.subtotal.bbox);
    add("discount", review.discount.bbox);
    add("total", review.total.bbox);
    review.items.forEach((i) => add(i.id, i.bbox));
    return out;
  }, [review]);

  useHotkey("alt+arrowleft", () => review.queue.prevId && navigate(`/scanner/review/${review.queue.prevId}`), { allowInInputs: true });
  useHotkey("alt+arrowright", () => review.queue.nextId && navigate(`/scanner/review/${review.queue.nextId}`), { allowInInputs: true });

  return (
    <div className="flex h-full flex-col">
      <PipelineBar review={review} />
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize="47" minSize="30">
          <DocumentViewer image={review.image} boxes={boxes} highlight={highlight} />
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="53" minSize="38">
          <ReviewForm review={review} onHighlight={setHighlight} />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function PipelineBar({ review }: { review: ReceiptReview }) {
  const { queue } = review;
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b px-7">
      <ol className="flex items-center gap-1.5" aria-label="Processing steps">
        {review.steps.map((s) => {
          const current = s.step === "review";
          return (
            <li
              key={s.step}
              aria-current={current ? "step" : undefined}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium",
                current ? "bg-brand-soft text-brand" : "bg-muted text-muted-foreground",
              )}
            >
              {current ? <span className="size-1.5 rounded-full bg-brand" aria-hidden /> : <Check className="size-3" aria-hidden />}
              {STEP_LABEL[s.step]}
              {s.ms !== undefined && <span className="font-normal num opacity-80">{(s.ms / 1000).toFixed(1)}s</span>}
            </li>
          );
        })}
      </ol>
      <span className="ml-auto hidden truncate text-xs text-muted-foreground 2xl:inline">{review.engine}</span>
      <div className="flex items-center gap-1 text-xs">
        <Button asChild={!!queue.prevId} variant="ghost" size="icon" className="size-7" disabled={!queue.prevId} aria-label="Previous receipt">
          {queue.prevId ? (
            <Link to={`/scanner/review/${queue.prevId}`}>
              <ChevronLeft className="size-3.5" />
            </Link>
          ) : (
            <ChevronLeft className="size-3.5" />
          )}
        </Button>
        <span className="text-muted-foreground num">
          {queue.index} of {queue.total} in queue
        </span>
        <Button asChild={!!queue.nextId} variant="ghost" size="icon" className="size-7" disabled={!queue.nextId} aria-label="Next receipt">
          {queue.nextId ? (
            <Link to={`/scanner/review/${queue.nextId}`}>
              <ChevronRight className="size-3.5" />
            </Link>
          ) : (
            <ChevronRight className="size-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}

function ReviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading receipt" className="flex h-full flex-col">
      <div className="flex h-12 items-center gap-2 border-b px-7">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-6 w-20 rounded-full" />
        ))}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="grid w-[47%] place-items-center border-r bg-sidebar">
          <div className="skeleton h-[70%] w-[55%]" />
        </div>
        <div className="flex flex-1 flex-col gap-4 px-6 py-5">
          <div className="skeleton h-5 w-52" />
          <div className="skeleton h-3 w-80" />
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-4 pt-2">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i}>
                <div className="skeleton h-3 w-20" />
                <div className="skeleton mt-2 h-[34px] w-full" />
              </div>
            ))}
          </div>
          <div className="skeleton mt-2 h-40 w-full" />
        </div>
      </div>
    </div>
  );
}
