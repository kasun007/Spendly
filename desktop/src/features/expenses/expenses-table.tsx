import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Paperclip,
  Repeat,
  Smartphone,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useOverlayOpen, useUi } from "@/app/ui-state";
import {
  CategoryDot,
  Money,
  StatusBadge,
} from "@/components/common";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useHotkey } from "@/hooks/use-hotkeys";
import { formatDate } from "@/lib/dates";
import { formatMoney, sumMinor } from "@/lib/money";
import { isTauri } from "@/lib/mobile";
import { isMobileQuickId } from "@/lib/mobile-inbox";
import { PhotoButton } from "@/features/mobile/photo-button";
import {
  useApprovePhoneDraft,
  useBulkUpdate,
  useDeleteExpenses,
} from "@/lib/mutations";
import { useCategories, useCategoryMap } from "@/lib/queries";
import type { Expense } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { GroupBy } from "./filter-bar";

const PAGE_SIZE = 20;
const col = createColumnHelper<Expense>();

/** An expense sent from a paired phone that hasn't been approved yet. */
export const isPhoneDraft = (e: Expense) =>
  isMobileQuickId(e.id) && e.status === "draft";

export function ExpensesTable({
  rows,
  groupBy,
  fetching,
  onExport,
}: {
  rows: Expense[];
  groupBy: GroupBy;
  fetching: boolean;
  onExport: (rows: Expense[]) => void;
}) {
  const { openEditExpense } = useUi();
  const overlay = useOverlayOpen();
  const categories = useCategoryMap();
  const { data: allCategories = [] } = useCategories();
  const del = useDeleteExpenses();
  const bulk = useBulkUpdate();
  const approve = useApprovePhoneDraft();
  const hasPhoneDrafts = rows.some(isPhoneDraft);

  const [sorting, setSorting] = useState<SortingState>([
    { id: "date", desc: true },
  ]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [active, setActive] = useState(0);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  // Grouping sorts by the group key first, then by the user's sort.
  const groupKey = (e: Expense): string => {
    switch (groupBy) {
      case "category":
        return categories.get(e.categoryId)?.name ?? "Uncategorised";
      case "vendor":
        return e.vendorId ? e.vendorName : "No vendor";
      case "status":
        return e.status[0].toUpperCase() + e.status.slice(1);
      default:
        return "";
    }
  };

  const columns = useMemo(
    () => [
      col.display({
        id: "select",
        size: 36,
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all on this page"
            checked={
              table.getIsAllPageRowsSelected()
                ? true
                : table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select ${row.original.number}`}
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
            onClick={(e) => e.stopPropagation()}
          />
        ),
      }),
      col.accessor("date", {
        header: "Date",
        size: 96,
        sortDescFirst: true,
        cell: (c) => (
          <span className="text-muted-foreground num">
            {formatDate(c.getValue())}
          </span>
        ),
      }),
      col.accessor("vendorName", {
        header: "Vendor",
        enableSorting: false,
        cell: (c) => (
          <span className="flex min-w-0 items-center gap-1.5">
            {c.row.original.vendorId ? (
              <span className="truncate font-medium">{c.getValue()}</span>
            ) : (
              <span className="truncate font-medium text-muted-foreground" title="No vendor">
                {c.getValue()}
              </span>
            )}
            {c.row.original.recurring && (
              <Repeat
                className="size-3 shrink-0 text-muted-foreground"
                aria-label="Recurring"
              />
            )}
            {c.row.original.projectName && (
              <span className="inline-flex max-w-[160px] shrink-0 items-center gap-1 rounded-sm border bg-card px-1.5 py-px text-[11px] text-muted-foreground" title={`Project: ${c.row.original.projectName}`}>
                <FolderKanban className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{c.row.original.projectName}</span>
              </span>
            )}
            {isMobileQuickId(c.row.original.id) && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border bg-card px-1.5 py-px text-[11px] text-muted-foreground">
                <Smartphone className="size-3" aria-hidden />
                Phone
              </span>
            )}
          </span>
        ),
      }),
      col.accessor("description", {
        header: "Description",
        enableSorting: false,
        cell: (c) => (
          <span className="block truncate text-muted-foreground">
            {c.getValue() || "—"}
          </span>
        ),
      }),
      col.accessor("categoryId", {
        header: "Category",
        size: 150,
        enableSorting: false,
        cell: (c) => <CategoryPill id={c.getValue()} />,
      }),
      col.accessor("paymentMethod", {
        header: "Payment",
        size: 110,
        enableSorting: false,
        cell: (c) => (
          <span className="text-muted-foreground">{c.getValue()}</span>
        ),
      }),
      col.accessor("status", {
        header: "Status",
        size: 84,
        enableSorting: false,
        cell: (c) => <StatusBadge status={c.getValue()} />,
      }),
      col.accessor("receiptId", {
        header: () => <Paperclip className="size-3.5" aria-label="Receipt" />,
        size: 36,
        enableSorting: false,
        cell: (c) => {
          const id = c.getValue();
          if (!id) return null;
          // Photos from the phone can be opened right here.
          if (id.startsWith("mobile:") && isTauri())
            return <PhotoButton receiptId={id.slice("mobile:".length)} label={`${c.row.original.vendorName} · ${c.row.original.number}`} />;
          return <Paperclip className="size-3.5 text-muted-foreground" aria-label="Has receipt" />;
        },
      }),
      col.accessor("amountMinor", {
        header: "Amount",
        size: 130,
        sortDescFirst: true,
        cell: (c) => {
          const e = c.row.original;
          return (
            <span className="flex flex-col items-end leading-tight">
              <Money minor={c.getValue()} className="font-semibold" />
              {e.originalCurrency && e.originalAmountMinor != null && (
                <span className="text-[11px] text-muted-foreground num" title={`1 ${e.originalCurrency} = ${e.fxRate} ${e.currency}`}>
                  {formatMoney(e.originalAmountMinor, e.originalCurrency)}
                </span>
              )}
            </span>
          );
        },
      }),
      ...(hasPhoneDrafts
        ? [
            col.display({
              id: "approve",
              size: 176,
              header: () => <span className="sr-only">Approve</span>,
              cell: ({ row }) =>
                isPhoneDraft(row.original) ? (
                  <span className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      className="h-7 gap-1 px-2.5 text-xs"
                      disabled={approve.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        approve.mutate(row.original);
                      }}
                    >
                      <Check className="size-3.5" aria-hidden />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      aria-label={`Discard ${row.original.vendorName} from phone`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmIds([row.original.id]);
                      }}
                    >
                      Discard
                    </Button>
                  </span>
                ) : null,
            }),
          ]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasPhoneDrafts, approve.isPending],
  );

  const sortedRows = useMemo(() => {
    if (groupBy === "none") return rows;
    return [...rows].sort((a, b) => groupKey(a).localeCompare(groupKey(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, groupBy, categories]);

  const table = useReactTable({
    data: sortedRows,
    columns,
    state: { sorting: groupBy === "none" ? sorting : [], rowSelection },
    getRowId: (r) => r.id,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } },
    enableRowSelection: true,
  });

  const pageRows = table.getRowModel().rows;
  const selected = rows.filter((r) => rowSelection[r.id]);
  const selectedTotal = sumMinor(selected.map((r) => r.amountMinor));
  const { pageIndex } = table.getState().pagination;
  const firstShown = rows.length ? pageIndex * PAGE_SIZE + 1 : 0;
  const lastShown = Math.min(rows.length, (pageIndex + 1) * PAGE_SIZE);

  useEffect(() => setActive(0), [pageIndex, groupBy, sorting]);
  useEffect(() => {
    tableRef.current
      ?.querySelector<HTMLElement>(`[data-row-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const activeRow = pageRows[active]?.original;
  const enabled = !overlay && !confirmIds;

  useHotkey("j", () => setActive((i) => Math.min(pageRows.length - 1, i + 1)), {
    enabled,
  });
  useHotkey("k", () => setActive((i) => Math.max(0, i - 1)), { enabled });
  useHotkey(
    "x",
    () =>
      activeRow &&
      setRowSelection((s) => ({ ...s, [activeRow.id]: !s[activeRow.id] })),
    { enabled },
  );
  useHotkey("enter", () => activeRow && openEditExpense(activeRow), {
    enabled,
  });
  useHotkey("e", () => activeRow && openEditExpense(activeRow), { enabled });
  useHotkey(
    "delete",
    () => {
      const ids = selected.length
        ? selected.map((s) => s.id)
        : activeRow
          ? [activeRow.id]
          : [];
      if (ids.length) setConfirmIds(ids);
    },
    { enabled },
  );
  useHotkey("escape", () => setRowSelection({}), {
    enabled: enabled && selected.length > 0,
  });
  useHotkey(
    "a",
    () => activeRow && isPhoneDraft(activeRow) && approve.mutate(activeRow),
    { enabled: enabled && hasPhoneDrafts },
  );

  const confirmRows = confirmIds
    ? rows.filter((r) => confirmIds.includes(r.id))
    : [];
  const confirmReceipts = confirmRows.filter((r) => r.receiptId).length;
  const confirmPhoneOnly =
    confirmRows.length > 0 && confirmRows.every(isPhoneDraft);

  let lastGroup: string | null = null;

  return (
    <div className="flex flex-col gap-3">
      {selected.length > 0 && (
        <div
          role="toolbar"
          aria-label="Bulk actions"
          className="flex h-11 items-center gap-1 rounded-[10px] bg-foreground px-3 text-[13px] text-background"
        >
          <span className="pr-3 font-medium num">
            {selected.length} selected · {formatMoney(selectedTotal)}
          </span>
          <BulkButton
            onClick={() =>
              bulk.mutate({
                ids: selected.map((s) => s.id),
                patch: { status: "paid" },
                before: selected,
              })
            }
          >
            Mark as paid
          </BulkButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <BulkButton>Change category</BulkButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              {allCategories
                .filter((c) => c.kind === "expense")
                .map((c) => (
                  <DropdownMenuItem
                    key={c.id}
                    onSelect={() =>
                      bulk.mutate({
                        ids: selected.map((s) => s.id),
                        patch: { categoryId: c.id },
                        before: selected,
                      })
                    }
                  >
                    <CategoryDot color={c.color} />
                    {c.name}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <BulkButton onClick={() => onExport(selected)}>Export</BulkButton>
          <div className="ml-auto flex items-center gap-2">
            <BulkButton
              className="text-[#FF8A8F] dark:text-[#B4232C]"
              onClick={() => setConfirmIds(selected.map((s) => s.id))}
            >
              Delete…
            </BulkButton>
            <button
              type="button"
              onClick={() => setRowSelection({})}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] opacity-70 hover:opacity-100"
            >
              <X className="size-3" /> Esc to clear
            </button>
          </div>
        </div>
      )}

      <div
        ref={tableRef}
        className={cn(
          "overflow-x-auto rounded-xl border bg-card transition-opacity",
          fetching && "opacity-70",
        )}
      >
        <table
          className="w-full min-w-[1000px] table-fixed border-collapse text-[13px]"
          aria-rowcount={rows.length}
        >
          <colgroup>
            {table.getVisibleLeafColumns().map((c) => (
              <col
                key={c.id}
                style={
                  ["vendorName", "description"].includes(c.id)
                    ? undefined
                    : { width: c.getSize() }
                }
              />
            ))}
          </colgroup>
          <thead className="bg-sidebar">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="h-[38px] border-b">
                {hg.headers.map((h) => {
                  const sortable = h.column.getCanSort() && groupBy === "none";
                  const dir = h.column.getIsSorted();
                  const right = h.column.id === "amountMinor";
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      aria-sort={
                        dir === "asc"
                          ? "ascending"
                          : dir === "desc"
                            ? "descending"
                            : undefined
                      }
                      className={cn(
                        "px-3 text-left text-xs font-medium text-muted-foreground first:pl-4",
                        right && "pr-4 text-right",
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className={cn(
                            "inline-flex items-center gap-1 hover:text-foreground",
                            right && "flex-row-reverse",
                          )}
                        >
                          {flexRender(
                            h.column.columnDef.header,
                            h.getContext(),
                          )}
                          {dir === "asc" ? (
                            <ArrowUp className="size-3" />
                          ) : dir === "desc" ? (
                            <ArrowDown className="size-3" />
                          ) : null}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {pageRows.map((row, i) => {
              const key = groupBy !== "none" ? groupKey(row.original) : null;
              const showGroup = key !== null && key !== lastGroup;
              lastGroup = key;
              const groupRows = showGroup
                ? rows.filter((r) => groupKey(r) === key)
                : [];
              return (
                <Fragment key={row.id}>
                  {showGroup && (
                    <tr className="h-9 border-b bg-muted/60">
                      <td
                        colSpan={columns.length}
                        className="px-4 text-xs font-medium"
                      >
                        {key}
                        <span className="ml-2 font-normal text-muted-foreground num">
                          {groupRows.length} ·{" "}
                          {formatMoney(
                            sumMinor(groupRows.map((r) => r.amountMinor)),
                          )}
                        </span>
                      </td>
                    </tr>
                  )}
                  <tr
                    data-row-index={i}
                    aria-selected={row.getIsSelected()}
                    onClick={() => {
                      setActive(i);
                      openEditExpense(row.original);
                    }}
                    className={cn(
                      "h-11 cursor-pointer border-b transition-colors last:border-b-0 hover:bg-brand-soft/40",
                      row.getIsSelected() &&
                        "bg-brand-soft hover:bg-brand-soft",
                      i === active && "shadow-[inset_2px_0_0_var(--brand)]",
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn(
                          "overflow-hidden px-3 first:pl-4",
                          cell.column.id === "amountMinor" && "pr-4 text-right",
                        )}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    ))}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="num">
          Showing {firstShown} to {lastShown} of {rows.length}
        </span>
        <span className="hidden lg:inline">
          Click or Enter to open · J and K to move · X to select{hasPhoneDrafts && " · A to approve"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft className="size-3.5" /> Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>

      <AlertDialog
        open={!!confirmIds}
        onOpenChange={(o) => !o && setConfirmIds(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">
              {confirmPhoneOnly
                ? `Discard ${confirmRows.length === 1 ? `${confirmRows[0]?.vendorName} from your phone` : `${confirmRows.length} phone expenses`}?`
                : `Delete ${confirmRows.length === 1 ? confirmRows[0]?.number : `${confirmRows.length} expenses`}?`}
            </AlertDialogTitle>
            {confirmPhoneOnly ? (
              <AlertDialogDescription className="text-[13px]">
                <span className="font-medium text-foreground num">
                  {formatMoney(sumMinor(confirmRows.map((r) => r.amountMinor)))}
                </span>{" "}
                won't be added to your expenses, and the phone will show it as
                discarded. This can't be undone.
              </AlertDialogDescription>
            ) : (
              <AlertDialogDescription className="text-[13px]">
                This removes{" "}
                <span className="font-medium text-foreground num">
                  {formatMoney(sumMinor(confirmRows.map((r) => r.amountMinor)))}
                </span>
                {confirmReceipts > 0 && (
                  <>
                    {" "}
                    and {confirmReceipts} attached receipt
                    {confirmReceipts === 1 ? "" : "s"}
                  </>
                )}
                . You can undo for 10 seconds afterwards.
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!confirmIds) return;
                del.mutate(confirmIds);
                setRowSelection({});
                setConfirmIds(null);
              }}
            >
              {confirmPhoneOnly ? "Discard" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function BulkButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "h-7 rounded-md px-2.5 text-[13px] transition-colors hover:bg-background/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-background/40",
        className,
      )}
      {...props}
    />
  );
}

export function TableSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading expenses"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="h-[38px] border-b bg-sidebar" />
      {Array.from({ length: 10 }, (_, i) => (
        <div
          key={i}
          className="flex h-11 items-center gap-6 border-b px-4 last:border-b-0"
        >
          <div className="skeleton size-4" />
          <div className="skeleton h-3 w-20" />
          <div className="skeleton h-3 w-40" />
          <div className="skeleton h-3 flex-1" />
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

/** Category as a pill tinted in its own colour, so categories are easy to scan down the list. */
function CategoryPill({ id }: { id: string }) {
  const c = useCategoryMap().get(id);
  if (!c) return <span className="text-muted-foreground">—</span>;
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium"
      style={{ background: `color-mix(in srgb, ${c.color} 13%, transparent)` }}
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />
      <span className="truncate text-foreground">{c.name}</span>
    </span>
  );
}
