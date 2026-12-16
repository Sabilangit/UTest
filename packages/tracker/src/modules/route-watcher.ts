export class RouteWatcher {
  private lastUrl: string;
  private timer: number | null = null;
  private origPush: typeof history.pushState;
  private origReplace: typeof history.replaceState;
  private onChange: (url: string) => void;

  constructor(onChange: (url: string) => void) {
    this.onChange = onChange;
    this.lastUrl = window.location.pathname + window.location.search;
    this.origPush = history.pushState.bind(history);
    this.origReplace = history.replaceState.bind(history);
  }

  start() {
    const check = () => {
      const current = window.location.pathname + window.location.search;
      if (current !== this.lastUrl) {
        this.lastUrl = current;
        this.onChange(current);
      }
    };

    history.pushState = (...args: Parameters<typeof history.pushState>) => {
      this.origPush(...args);
      check();
    };
    history.replaceState = (...args: Parameters<typeof history.replaceState>) => {
      this.origReplace(...args);
      check();
    };

    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);
    this.timer = window.setInterval(check, 500);
  }

  stop() {
    history.pushState = this.origPush;
    history.replaceState = this.origReplace;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}
