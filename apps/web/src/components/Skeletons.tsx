export function StudyListSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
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
