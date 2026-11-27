export type DebouncedSaver = {
  /** Asks for a save after the quiet period; asking again restarts the wait. */
  schedule(): void;
  /** Saves now if one is waiting, and resolves once every save in progress has finished. Never rejects. */
  flush(): Promise<void>;
  /** Forgets a waiting save. A save already running is left to finish. */
  cancel(): void;
};

export function createDebouncedSaver(
  save: () => Promise<void>,
  options: { delayMs?: number; onError?: (error: unknown) => void } = {},
): DebouncedSaver {
  const { delayMs = 1000, onError } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  // Saves run strictly one after another, so a slow write can never be overtaken by a newer one.
  let chain: Promise<void> = Promise.resolve();

  const run = () => {
    timer = undefined;
    waiting = false;
    chain = chain.then(async () => {
      try {
        await save();
      } catch (error) {
        onError?.(error);
      }
    });
    return chain;
  };

  return {
    schedule() {
      waiting = true;
      clearTimeout(timer);
      timer = setTimeout(run, delayMs);
    },
    async flush() {
      if (waiting) {
        clearTimeout(timer);
        await run();
      } else {
        await chain;
      }
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      waiting = false;
    },
  };
}
