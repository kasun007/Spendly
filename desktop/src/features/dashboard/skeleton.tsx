/** Dashboard loading state with the same shape as the final layout. */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard" className="flex flex-col gap-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border bg-card p-4">
            <div className="skeleton h-3 w-24" />
            <div className="skeleton mt-3 h-6 w-40" />
            <div className="skeleton mt-2.5 h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="@container">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(360px,1fr))] gap-3">
        <div className="rounded-xl border bg-card p-[18px] @min-[732px]:col-span-2">
          <div className="skeleton h-4 w-36" />
          <div className="mt-6 flex h-[196px] items-end gap-4">
            {[45, 60, 52, 70, 64, 58, 75, 66, 80, 62, 71, 40].map((h, i) => (
              <div key={i} className="skeleton flex-1 rounded-b-none" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border bg-card p-[18px]">
            <div className="skeleton h-4 w-36" />
            {[0, 1, 2, 3, 4].map((j) => (
              <div key={j} className="mt-4">
                <div className="skeleton h-3 w-full" />
                <div className="skeleton mt-2 h-1.5 w-full" />
              </div>
            ))}
          </div>
        ))}
        <div className="rounded-xl border bg-card p-[18px] @min-[732px]:col-span-2">
          <div className="skeleton h-4 w-40" />
          {[0, 1, 2, 3, 4, 5].map((j) => (
            <div key={j} className="skeleton mt-4 h-5 w-full" />
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}
