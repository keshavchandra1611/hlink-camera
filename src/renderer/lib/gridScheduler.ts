// Asks many cameras for a picture, one after another, so they never all answer at once.
//  - Camera number i starts i/N of the way through the first cycle (100 cameras, 3 s: one every 30 ms).
//  - After that each camera is asked again `intervalMs` after its last request began.
//  - Only `maxInFlight` requests run at a time, the rest wait their turn.
//  - A camera that fails is asked less and less often (up to `maxBackoffMs`), so missing cameras cannot hold up the others.

export interface Scheduler {
  start(ips: string[]): void;
  stop(): void;
}

export function createScheduler(opts: {
  intervalMs: number;
  maxInFlight?: number;
  maxBackoffMs?: number;
  /** Fetch one picture for this camera. Throw to say it failed. */
  run(ip: string): Promise<void>;
}): Scheduler {
  const { intervalMs, run } = opts;
  const maxInFlight = opts.maxInFlight ?? 6;
  const maxBackoffMs = opts.maxBackoffMs ?? 30000;

  let generation = 0;
  let inFlight = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const waiting: Array<() => void> = [];

  const acquire = (): Promise<void> => new Promise((resolve) => {
    const take = () => { inFlight++; resolve(); };
    if (inFlight < maxInFlight) take(); else waiting.push(take);
  });
  const release = () => {
    inFlight--;
    waiting.shift()?.();
  };

  function loop(ip: string, gen: number, delay: number, fails: number): void {
    const timer = setTimeout(async () => {
      timers.delete(timer);
      if (gen !== generation) return;
      await acquire();
      if (gen !== generation) { release(); return; }
      const startedAt = Date.now();
      let failed = false;
      try { await run(ip); } catch { failed = true; } finally { release(); }
      if (gen !== generation) return;
      const nextFails = failed ? fails + 1 : 0;
      const next = failed ? Math.min(maxBackoffMs, intervalMs * 2 ** nextFails) : Math.max(0, intervalMs - (Date.now() - startedAt));
      loop(ip, gen, next, nextFails);
    }, delay);
    timers.add(timer);
  }

  const stop = (): void => {
    generation++;
    timers.forEach((t) => clearTimeout(t));
    timers.clear();
  };

  return {
    start(ips: string[]): void {
      stop();
      const gen = generation;
      ips.forEach((ip, i) => loop(ip, gen, Math.round((i * intervalMs) / ips.length), 0));
    },
    stop,
  };
}
