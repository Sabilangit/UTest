import { nativeAddListener, nativeRemoveListener } from './native-dom.js';

export class RouteWatcher {
  private lastUrl: string;
  private timer: number | null = null;
  private origPush: typeof history.pushState;
  private origReplace: typeof history.replaceState;
  private onChange: (url: string) => void;
  private boundCheck: () => void;

  constructor(onChange: (url: string) => void) {
    this.onChange = onChange;
    this.lastUrl = window.location.pathname + window.location.search + window.location.hash;
    this.origPush = history.pushState.bind(history);
    this.origReplace = history.replaceState.bind(history);
    this.boundCheck = () => {
      const current = window.location.pathname + window.location.search + window.location.hash;
      if (current !== this.lastUrl) {
        this.lastUrl = current;
        this.onChange(current);
      }
    };
  }

  start() {
    history.pushState = (...args: Parameters<typeof history.pushState>) => {
      this.origPush(...args);
      this.boundCheck();
    };
    history.replaceState = (...args: Parameters<typeof history.replaceState>) => {
      this.origReplace(...args);
      this.boundCheck();
    };

    nativeAddListener(window, 'popstate', this.boundCheck);
    nativeAddListener(window, 'hashchange', this.boundCheck);
    this.timer = window.setInterval(this.boundCheck, 500);
  }

  stop() {
    history.pushState = this.origPush;
    history.replaceState = this.origReplace;
    nativeRemoveListener(window, 'popstate', this.boundCheck);
    nativeRemoveListener(window, 'hashchange', this.boundCheck);
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
