// A one-shot timer that can be set again or cleared at any time. It forgets itself as it fires, because the BUSY
// Bar logs an error when a timer that already fired is cleared.

export interface Timer {
  /** Runs `run` in `ms`, in place of whatever this timer was set to before. */
  set(ms: number, run: () => void): void;
  clear(): void;
  /** True from `set` until it fires or is cleared. */
  readonly pending: boolean;
}

export function createTimer(): Timer {
  let id: ReturnType<typeof setTimeout> | undefined;
  const clear = (): void => {
    if (id !== undefined) clearTimeout(id);
    id = undefined;
  };
  return {
    set(ms: number, run: () => void): void {
      clear();
      id = setTimeout(() => {
        id = undefined;
        run();
      }, ms);
    },
    clear,
    get pending(): boolean {
      return id !== undefined;
    },
  };
}
