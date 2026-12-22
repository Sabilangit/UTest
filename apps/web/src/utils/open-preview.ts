export function openPendingPreviewTab(): Window | null {
  const win = window.open('about:blank', '_blank');
  if (win) {
    try {
      win.opener = null;
    } catch {
      // Ignore restricted opener access
    }
  }
  return win;
}

export function resolvePreviewUrl(rawUrl: string, sameApp: boolean): string {
  if (!sameApp) return rawUrl;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl;
  }
}

export function finalizePreviewTab(
  win: Window | null,
  rawUrl: string,
  opts: { sameApp: boolean; onBlocked: (url: string) => void },
): boolean {
  const targetUrl = resolvePreviewUrl(rawUrl, opts.sameApp);
  if (win && !win.closed) {
    win.location.href = targetUrl;
    return true;
  }
  navigator.clipboard?.writeText(targetUrl).catch(() => {});
  opts.onBlocked(targetUrl);
  return false;
}
