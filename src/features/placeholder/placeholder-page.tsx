import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { EmptyState, PageTitle } from "@/components/common";
import { Button } from "@/components/ui/button";

/** Modules that are routed and navigable now, and get built in later milestones. */
export function PlaceholderPage({
  title,
  icon,
  milestone,
  body,
}: {
  title: string;
  icon: LucideIcon;
  milestone: string;
  body: string;
}) {
  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle title={title} />
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={icon}
          title={`${title} arrives in ${milestone}`}
          body={body}
          actions={
            <Button asChild variant="outline">
              <Link to="/">Back to dashboard</Link>
            </Button>
          }
          hint="Press Ctrl K / ⌘ K to jump anywhere."
        />
      </div>
    </div>
  );
}
