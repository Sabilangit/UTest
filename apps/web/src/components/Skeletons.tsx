export function StudyListSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Memuat daftar studi" className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-mz-surface border border-mz-border rounded-xl p-4 space-y-2"
          >
            <div className="h-3 w-20 animate-pulse bg-mz-tile rounded" />
            <div className="h-7 w-14 animate-pulse bg-mz-tile rounded-md" />
            <div className="h-3 w-24 animate-pulse bg-mz-tile rounded" />
          </div>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" aria-hidden="true">
        <div className="h-9 w-72 animate-pulse bg-mz-surface border border-mz-border rounded-lg" />
        <div className="h-9 w-64 animate-pulse bg-mz-surface border border-mz-border rounded-lg" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 animate-pulse bg-mz-tile rounded-lg shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-4 w-40 animate-pulse bg-mz-tile rounded" />
                <div className="h-3 w-32 animate-pulse bg-mz-tile rounded" />
              </div>
              <div className="h-5 w-14 animate-pulse bg-mz-tile rounded-full" />
            </div>
            <div className="h-16 w-full animate-pulse bg-mz-tile rounded-xl" />
            <div className="flex items-center gap-2 pt-2.5 border-t border-mz-border">
              <div className="h-8 w-24 animate-pulse bg-mz-tile rounded-lg" />
              <div className="h-8 w-16 animate-pulse bg-mz-tile rounded-lg" />
              <div className="h-8 w-8 ml-auto animate-pulse bg-mz-tile rounded-lg" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">Memuat daftar studi...</span>
    </div>
  );
}

export function BuilderSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat editor studi"
      className="lg:h-[calc(100dvh-56px)] grid grid-cols-1 lg:grid-cols-[288px_minmax(380px,450px)_1fr] bg-mz-surface"
    >
      {/* Left Rail Skeleton */}
      <div className="border-r border-mz-border p-3 space-y-2.5" aria-hidden="true">
        <div className="h-8 w-36 animate-pulse bg-mz-tile rounded-lg mb-3" />
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-2.5 rounded-xl border border-mz-border flex items-center gap-2.5"
          >
            <div className="w-8 h-8 rounded-lg animate-pulse bg-mz-tile shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-28 animate-pulse bg-mz-tile rounded" />
              <div className="h-2.5 w-20 animate-pulse bg-mz-tile rounded" />
            </div>
          </div>
        ))}
      </div>

      {/* Middle Inspector Skeleton */}
      <div className="border-r border-mz-border p-5 space-y-4" aria-hidden="true">
        <div className="h-5 w-36 animate-pulse bg-mz-tile rounded" />
        <div className="space-y-2">
          <div className="h-3 w-20 animate-pulse bg-mz-tile rounded" />
          <div className="h-9 w-full animate-pulse bg-mz-tile rounded-lg" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-24 animate-pulse bg-mz-tile rounded" />
          <div className="h-20 w-full animate-pulse bg-mz-tile rounded-lg" />
        </div>
        <div className="space-y-2 pt-2">
          <div className="h-3 w-28 animate-pulse bg-mz-tile rounded" />
          <div className="h-24 w-full animate-pulse bg-mz-tile rounded-xl" />
        </div>
      </div>

      {/* Right Stage Skeleton */}
      <div className="hidden lg:flex flex-col bg-mz-canvas" aria-hidden="true">
        <div className="h-12 bg-mz-surface border-b border-mz-border px-4 flex items-center gap-4">
          <div className="h-4 w-16 animate-pulse bg-mz-tile rounded" />
          <div className="h-4 w-20 animate-pulse bg-mz-tile rounded" />
        </div>
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-full max-w-sm h-72 animate-pulse bg-mz-surface border border-mz-border rounded-2xl" />
        </div>
      </div>

      <span className="sr-only">Memuat editor studi...</span>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat analitik studi"
      className="lg:h-[calc(100dvh-56px)] flex flex-col lg:flex-row bg-mz-surface"
    >
      {/* Left Results Rail Skeleton */}
      <div className="lg:w-[280px] border-b lg:border-b-0 lg:border-r border-mz-border p-3 space-y-2.5 shrink-0" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="p-2.5 rounded-xl border border-mz-border flex items-center gap-2.5"
          >
            <div className="w-8 h-8 rounded-lg animate-pulse bg-mz-tile shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-28 animate-pulse bg-mz-tile rounded" />
              <div className="h-2.5 w-20 animate-pulse bg-mz-tile rounded" />
            </div>
          </div>
        ))}
      </div>

      {/* Right Results Workspace Skeleton */}
      <div className="flex-1 bg-mz-canvas p-6 space-y-5" aria-hidden="true">
        <div className="max-w-5xl mx-auto space-y-5">
          <div className="h-8 w-28 animate-pulse bg-mz-surface border border-mz-border rounded-lg" />
          <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl animate-pulse bg-mz-tile" />
                <div className="space-y-1.5">
                  <div className="h-5 w-48 animate-pulse bg-mz-tile rounded" />
                  <div className="h-3 w-32 animate-pulse bg-mz-tile rounded" />
                </div>
              </div>
              <div className="flex gap-2">
                <div className="h-14 w-24 animate-pulse bg-mz-tile rounded-xl" />
                <div className="h-14 w-24 animate-pulse bg-mz-tile rounded-xl" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-2">
              <div className="h-20 animate-pulse bg-mz-tile rounded-xl" />
              <div className="h-20 animate-pulse bg-mz-tile rounded-xl" />
              <div className="h-20 animate-pulse bg-mz-tile rounded-xl" />
            </div>
          </div>
          <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-3">
            <div className="h-4 w-40 animate-pulse bg-mz-tile rounded" />
            <div className="h-10 w-full animate-pulse bg-mz-tile rounded-lg" />
            <div className="h-10 w-full animate-pulse bg-mz-tile rounded-lg" />
          </div>
        </div>
      </div>

      <span className="sr-only">Memuat analitik studi...</span>
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat tabel laporan"
      className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden"
    >
      <div aria-hidden="true">
        <div className="px-4 py-3 border-b border-mz-border bg-mz-tile">
          <div className="h-3.5 w-40 animate-pulse bg-mz-border/60 rounded" />
        </div>
        <div className="divide-y divide-mz-border">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="h-4 w-24 animate-pulse bg-mz-tile rounded-md" />
              <div className="h-4 w-32 animate-pulse bg-mz-tile rounded-md" />
              <div className="h-4 w-20 animate-pulse bg-mz-tile rounded-md" />
              <div className="h-6 w-16 animate-pulse bg-mz-tile rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Memuat tabel laporan...</span>
    </div>
  );
}
