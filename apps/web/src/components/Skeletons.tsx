export function StudyListSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="h-5 w-44 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-5 w-16 animate-pulse bg-zinc-200/70 rounded-full" />
          </div>
          <div className="h-4 w-56 animate-pulse bg-zinc-200/70 rounded" />
          <div className="flex items-center gap-4 pt-1">
            <div className="h-4 w-24 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-4 w-20 animate-pulse bg-zinc-200/70 rounded" />
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-zinc-100">
            <div className="h-8 w-16 animate-pulse bg-zinc-200/70 rounded-md" />
            <div className="h-8 w-16 animate-pulse bg-zinc-200/70 rounded-md" />
            <div className="h-8 w-20 animate-pulse bg-zinc-200/70 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function BuilderSkeleton() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6" aria-hidden="true">
      <div className="h-12 w-full animate-pulse bg-zinc-200/70 rounded-lg" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <div className="h-40 w-full animate-pulse bg-zinc-200/70 rounded-lg" />
          <div className="h-56 w-full animate-pulse bg-zinc-200/70 rounded-lg" />
        </div>
        <div className="lg:col-span-5">
          <div className="h-72 w-full animate-pulse bg-zinc-200/70 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-5" aria-hidden="true">
      <div className="h-14 w-full animate-pulse bg-zinc-200/70 rounded-lg" />
      <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
        <div className="h-4 w-48 animate-pulse bg-zinc-200/70 rounded" />
        <div className="h-3.5 w-full animate-pulse bg-zinc-200/70 rounded" />
        <div className="h-3.5 w-5/6 animate-pulse bg-zinc-200/70 rounded" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
            <div className="h-3.5 w-24 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-7 w-20 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-3 w-28 animate-pulse bg-zinc-200/70 rounded" />
          </div>
        ))}
      </div>
      <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
        <div className="h-4 w-36 animate-pulse bg-zinc-200/70 rounded" />
        <div className="h-8 w-full animate-pulse bg-zinc-200/70 rounded" />
        <div className="h-8 w-full animate-pulse bg-zinc-200/70 rounded" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden" aria-hidden="true">
      <div className="px-4 py-3 border-b border-zinc-200">
        <div className="h-4 w-40 animate-pulse bg-zinc-200/70 rounded" />
      </div>
      <div className="divide-y divide-zinc-100">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-4 py-3 flex items-center justify-between gap-4">
            <div className="h-4 w-24 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-4 w-32 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-4 w-20 animate-pulse bg-zinc-200/70 rounded" />
            <div className="h-6 w-16 animate-pulse bg-zinc-200/70 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
