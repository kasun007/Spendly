import { ArrowRight, FileText, Inbox, Upload } from "lucide-react";
import { Link } from "react-router";
import { useRef } from "react";
import { importReceiptFiles } from "@/lib/import-receipts";
import { EmptyState, ErrorState, Kbd, PageTitle, Panel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useReceiptQueue } from "@/lib/queries";

export function ScannerPage() {
  const { data, isPending, error, refetch } = useReceiptQueue();
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Receipt Scanner"
        summary={data ? `${data.length} receipt${data.length === 1 ? "" : "s"} waiting for review` : " "}
        actions={
          data && data.length > 0 ? (
            <Button asChild className="h-[34px] bg-brand text-brand-foreground hover:bg-brand/90">
              <Link to={`/scanner/review/${data[0].id}`}>
                Start review <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          ) : null
        }
      />

      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void importReceiptFiles(files);
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed bg-sidebar px-6 py-10 text-center transition-colors hover:border-brand hover:bg-brand-soft"
      >
        <Upload className="size-6 text-muted-foreground" strokeWidth={1.6} />
        <span className="text-[13px] font-medium">Drop receipts here, or click to choose files</span>
        <span className="text-xs text-muted-foreground">
          JPG, PNG, WEBP or PDF · paste with <Kbd keys="mod+v" />
        </span>
      </button>

      <Panel title="Review queue" bodyClassName="p-0 pt-2">
        {error ? (
          <div className="p-4">
            <ErrorState error={error} onRetry={() => refetch()} />
          </div>
        ) : isPending ? (
          <div className="flex flex-col gap-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="skeleton h-11" />
            ))}
          </div>
        ) : data.length === 0 ? (
          <EmptyState icon={Inbox} title="All caught up" body="No receipts are waiting for review." hint="Press S to scan another." />
        ) : (
          <ul className="divide-y border-t">
            {data.map((r, i) => (
              <li key={r.id}>
                <Link to={`/scanner/review/${r.id}`} className="flex h-11 items-center gap-3 px-[18px] text-[13px] hover:bg-muted">
                  <FileText className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
                  <span className="font-medium">{r.fileName}</span>
                  <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">Ready for review</span>
                  <span className="ml-auto text-xs text-muted-foreground">{i + 1} of {data.length}</span>
                  <ArrowRight className="size-3.5 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
