import { Archive, ArchiveRestore, ChevronDown, MoreHorizontal, Pencil, Plus, Tags } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CategoryDot, EmptyState, ErrorState, PageTitle, ShortcutHint } from "@/components/common";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useOverlayOpen } from "@/app/ui-state";
import { useHotkey } from "@/hooks/use-hotkeys";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useSaveCategory } from "@/lib/mutations";
import { useCategories, useCategoryStats } from "@/lib/queries";
import type { Category, CategoryKind, CategoryStat } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CategoryDialog } from "./category-dialog";

export function CategoriesPage() {
  const [params, setParams] = useSearchParams();
  const kind: CategoryKind = params.get("kind") === "income" ? "income" : "expense";
  const { data: categories, error, isPending, refetch } = useCategories();
  const { data: stats } = useCategoryStats();
  const save = useSaveCategory();
  const overlay = useOverlayOpen();
  const [dialog, setDialog] = useState<{ open: boolean; editing?: Category }>({ open: false });
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    document.title = "Categories · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);
  useHotkey("n", () => setDialog({ open: true }), { enabled: !overlay && !dialog.open, priority: 1 });

  const statMap = useMemo(() => new Map((stats ?? []).map((s) => [s.categoryId, s])), [stats]);
  const ofKind = (categories ?? []).filter((c) => c.kind === kind);
  const active = ofKind.filter((c) => !c.archived).sort((a, b) => (statMap.get(b.id)?.count ?? 0) - (statMap.get(a.id)?.count ?? 0));
  const archived = ofKind.filter((c) => c.archived);
  const counts = { expense: (categories ?? []).filter((c) => c.kind === "expense" && !c.archived).length, income: (categories ?? []).filter((c) => c.kind === "income" && !c.archived).length };

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Categories"
        summary={categories ? `${counts.expense} expense · ${counts.income} income categories` : " "}
        actions={
          <Button onClick={() => setDialog({ open: true })}>
            <Plus className="size-4" aria-hidden />
            New category
            <ShortcutHint keys="n" />
          </Button>
        }
      />

      <div role="tablist" aria-label="Category type" className="flex gap-5 border-b">
        {(["expense", "income"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setParams(k === "income" ? { kind: k } : {}, { replace: true })}
            className={cn(
              "-mb-px border-b-2 pb-2.5 text-[13px] transition-colors",
              kind === k ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {k === "expense" ? "Expense" : "Income"} <span className="ml-1 text-muted-foreground num">{counts[k]}</span>
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isPending ? (
        <ListSkeleton />
      ) : active.length === 0 && archived.length === 0 ? (
        <EmptyState
          icon={Tags}
          title={`No ${kind} categories`}
          body="Categories group your records for budgets and reports."
          actions={<Button onClick={() => setDialog({ open: true })}>New category</Button>}
        />
      ) : (
        <>
          <ul className="overflow-hidden rounded-xl border bg-card" aria-label={`${kind === "expense" ? "Expense" : "Income"} categories`}>
            {active.map((c) => (
              <CategoryRow
                key={c.id}
                category={c}
                stat={statMap.get(c.id)}
                onEdit={() => setDialog({ open: true, editing: c })}
                onArchive={() => save.mutate({ id: c.id, patch: { archived: true } })}
              />
            ))}
            {active.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-muted-foreground">All {kind} categories are archived.</li>}
          </ul>

          {archived.length > 0 && (
            <section>
              <button
                className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((s) => !s)}
              >
                <ChevronDown className={cn("size-4 transition-transform", !showArchived && "-rotate-90")} aria-hidden />
                Archived <span className="num">({archived.length})</span>
              </button>
              {showArchived && (
                <>
                  <p className="mt-2 text-xs text-muted-foreground">Archived categories stay on past records but can't be chosen for new ones.</p>
                  <ul className="mt-2 overflow-hidden rounded-xl border bg-card opacity-80">
                    {archived.map((c) => (
                      <CategoryRow
                        key={c.id}
                        category={c}
                        stat={statMap.get(c.id)}
                        onEdit={() => setDialog({ open: true, editing: c })}
                        onRestore={() => save.mutate({ id: c.id, patch: { archived: false } })}
                      />
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </>
      )}

      <CategoryDialog open={dialog.open} editing={dialog.editing} kind={kind} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))} />
    </div>
  );
}

function CategoryRow({
  category: c,
  stat,
  onEdit,
  onArchive,
  onRestore,
}: {
  category: Category;
  stat?: CategoryStat;
  onEdit: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
}) {
  const noun = c.kind === "expense" ? "expense" : "entry";
  const count = stat?.count ?? 0;
  const listHref = c.kind === "expense" ? `/expenses?cat=${encodeURIComponent(c.id)}` : `/income?cat=${encodeURIComponent(c.id)}`;
  return (
    <li className="flex items-center gap-4 border-b px-4 py-3 last:border-b-0">
      <button
        onClick={onEdit}
        aria-label={`Change colour of ${c.name}`}
        className="grid size-8 shrink-0 place-items-center rounded-md border transition-colors hover:bg-muted"
      >
        <CategoryDot color={c.color} className="size-3.5 rounded-[3px]" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{c.name}</div>
        <div className="text-xs text-muted-foreground num">
          {count === 0 ? (
            "Not used yet"
          ) : (
            <>
              <Link to={listHref} className="hover:text-foreground hover:underline">
                {count} {noun === "entry" ? (count === 1 ? "entry" : "entries") : count === 1 ? "expense" : "expenses"}
              </Link>
              {stat?.lastDate && ` · last ${formatDate(stat.lastDate)}`}
            </>
          )}
        </div>
      </div>
      <div className="text-right">
        <div className="text-[13px] font-medium num">{formatMoney(stat?.thisMonthMinor ?? 0)}</div>
        <div className="text-[11px] text-muted-foreground">this month</div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${c.name}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="size-4" aria-hidden />
            Rename or recolour
          </DropdownMenuItem>
          {onArchive && (
            <DropdownMenuItem onSelect={onArchive}>
              <Archive className="size-4" aria-hidden />
              Archive
            </DropdownMenuItem>
          )}
          {onRestore && (
            <DropdownMenuItem onSelect={onRestore}>
              <ArchiveRestore className="size-4" aria-hidden />
              Restore
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading categories" className="overflow-hidden rounded-xl border bg-card">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b px-4 py-3 last:border-b-0">
          <div className="skeleton size-8" />
          <div className="flex-1">
            <div className="skeleton h-3 w-32" />
            <div className="skeleton mt-2 h-2.5 w-48" />
          </div>
          <div className="skeleton h-3 w-20" />
        </div>
      ))}
    </div>
  );
}
