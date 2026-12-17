interface NativeDomSnapshot {
  add: typeof EventTarget.prototype.addEventListener;
  rem: typeof EventTarget.prototype.removeEventListener;
  fetch: typeof window.fetch;
}

function getSnapshot(): NativeDomSnapshot | null {
  const w = window as unknown as { __utest_native?: NativeDomSnapshot };
  return w.__utest_native ?? null;
}

/**
 * Registers an event listener using the pre-app native `EventTarget.prototype.addEventListener`
 * captured by `tracker.js`, bypassing host SPA routers that track & strip page listeners on route changes.
 */
export function nativeAddListener(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
): void {
  const fn = getSnapshot()?.add ?? EventTarget.prototype.addEventListener;
  fn.call(target, type, listener, options);
}

/**
 * Removes an event listener using the captured native `removeEventListener`.
 */
export function nativeRemoveListener(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | EventListenerOptions,
): void {
  const fn = getSnapshot()?.rem ?? EventTarget.prototype.removeEventListener;
  fn.call(target, type, listener, options);
}

/**
 * Calls the pre-app native `window.fetch` so host SPA abort wrappers never cancel UTest telemetry requests.
 */
export function nativeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const fn = getSnapshot()?.fetch;
  if (fn) {
    return fn.call(window, input, init);
  }
  return window.fetch(input, init);
}
