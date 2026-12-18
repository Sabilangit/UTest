export function StudyListSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Memuat daftar studi" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" aria-hidden="true">
        <div className="h-9 w-72 animate-pulse bg-ios-fill rounded-xl" />
        <div className="h-9 w-64 animate-pulse bg-ios-fill rounded-xl" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-4 shadow-[var(--ios-shadow-card)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="h-5 w-44 animate-pulse bg-ios-fill rounded-lg" />
              <div className="h-5 w-16 animate-pulse bg-ios-fill rounded-full" />
            </div>
            <div className="h-3.5 w-52 animate-pulse bg-ios-fill rounded-md" />
            <div className="h-14 w-full animate-pulse bg-ios-fill-secondary rounded-xl" />
            <div className="flex items-center gap-2 pt-2 border-t border-ios-sep">
              <div className="h-8 w-16 animate-pulse bg-ios-fill rounded-xl" />
              <div className="h-8 w-16 animate-pulse bg-ios-fill rounded-xl" />
              <div className="h-8 w-8 ml-auto animate-pulse bg-ios-fill rounded-xl" />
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
      className="max-w-6xl mx-auto px-4 py-6 space-y-6"
    >
      <div className="space-y-6" aria-hidden="true">
        <div className="h-12 w-full animate-pulse bg-ios-fill rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-40 w-full animate-pulse bg-ios-surface border border-ios-sep rounded-2xl" />
            <div className="h-56 w-full animate-pulse bg-ios-surface border border-ios-sep rounded-2xl" />
          </div>
          <div className="lg:col-span-5">
            <div className="h-72 w-full animate-pulse bg-ios-surface border border-ios-sep rounded-2xl" />
          </div>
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
      className="max-w-6xl mx-auto px-4 py-6 space-y-5"
    >
      <div className="space-y-5" aria-hidden="true">
        <div className="h-14 w-full animate-pulse bg-ios-fill rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-3">
            <div className="h-4 w-48 animate-pulse bg-ios-fill rounded" />
            <div className="h-3.5 w-full animate-pulse bg-ios-fill rounded" />
            <div className="h-3.5 w-5/6 animate-pulse bg-ios-fill rounded" />
            <div className="h-3.5 w-4/6 animate-pulse bg-ios-fill rounded" />
          </div>
          <div className="lg:col-span-5 bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-4">
            <div className="h-8 w-28 animate-pulse bg-ios-fill rounded-lg" />
            <div className="h-2.5 w-full animate-pulse bg-ios-fill rounded-full" />
            <div className="grid grid-cols-3 gap-3 pt-2">
              <div className="h-12 animate-pulse bg-ios-fill rounded-xl" />
              <div className="h-12 animate-pulse bg-ios-fill rounded-xl" />
              <div className="h-12 animate-pulse bg-ios-fill rounded-xl" />
            </div>
          </div>
        </div>
        <div className="bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-3">
          <div className="h-4 w-56 animate-pulse bg-ios-fill rounded" />
          <div className="h-3.5 w-full animate-pulse bg-ios-fill rounded-full" />
          <div className="h-3.5 w-full animate-pulse bg-ios-fill rounded-full" />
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
      className="bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]"
    >
      <div aria-hidden="true">
        <div className="px-4 py-3 border-b border-ios-sep">
          <div className="h-4 w-40 animate-pulse bg-ios-fill rounded-md" />
        </div>
        <div className="divide-y divide-ios-sep">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="h-4 w-24 animate-pulse bg-ios-fill rounded-md" />
              <div className="h-4 w-32 animate-pulse bg-ios-fill rounded-md" />
              <div className="h-4 w-20 animate-pulse bg-ios-fill rounded-md" />
              <div className="h-6 w-16 animate-pulse bg-ios-fill rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Memuat tabel laporan...</span>
    </div>
  );
}
