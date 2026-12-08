import { useQuery } from "@tanstack/react-query";
import { ImageIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mobile } from "@/lib/mobile";

/** A small button that opens the photo a phone attached to an expense. */
export function PhotoButton({ receiptId, label }: { receiptId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const { data, isPending, error } = useQuery({ queryKey: ["mobile", "photo", receiptId], queryFn: () => mobile.receiptImages(receiptId), enabled: open, staleTime: Infinity });
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={`View photo for ${label}`}
        title="View photo"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <ImageIcon className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{label}</DialogTitle>
            <DialogDescription className="text-xs">Photo taken on the phone.</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[70vh] place-items-center overflow-auto rounded-lg bg-muted">
            {isPending ? (
              <div className="skeleton h-[420px] w-full" aria-busy="true" />
            ) : error ? (
              <p className="p-8 text-[13px] text-muted-foreground">The photo couldn't be loaded.</p>
            ) : (
              <img src={data?.original} alt={`Photo for ${label}`} className="max-w-full object-contain" />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
