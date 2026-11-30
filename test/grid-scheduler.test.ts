import test from 'node:test';
import assert from 'node:assert';
import { createScheduler } from '../src/renderer/lib/gridScheduler';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('cameras start spread across the first cycle, not all at once', async () => {
  const first = new Map<string, number>();
  const t0 = Date.now();
  const s = createScheduler({ intervalMs: 400, run: async (ip) => { if (!first.has(ip)) first.set(ip, Date.now() - t0); } });
  s.start(['a', 'b', 'c', 'd']); // expected starts at about 0, 100, 200, 300 ms
  await sleep(450);
  s.stop();
  const times = ['a', 'b', 'c', 'd'].map((ip) => first.get(ip) as number);
  assert.ok(times.every((t) => t !== undefined), 'every camera was asked');
  assert.ok(times[3] - times[0] >= 200, `spread out: ${times}`);
  assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]), 'in order');
});

test('each camera is asked again every interval', async () => {
  const calls: Record<string, number> = { a: 0, b: 0 };
  const s = createScheduler({ intervalMs: 100, run: async (ip) => { calls[ip]++; } });
  s.start(['a', 'b']);
  await sleep(560);
  s.stop();
  assert.ok(calls.a >= 4 && calls.a <= 7, `a=${calls.a}`);
  assert.ok(calls.b >= 4 && calls.b <= 7, `b=${calls.b}`);
});

test('no more than maxInFlight requests run at the same time', async () => {
  let now = 0, peak = 0;
  const s = createScheduler({
    intervalMs: 60, maxInFlight: 2,
    run: async () => { now++; peak = Math.max(peak, now); await sleep(50); now--; },
  });
  s.start(['a', 'b', 'c', 'd', 'e', 'f']);
  await sleep(400);
  s.stop();
  assert.strictEqual(peak, 2);
});

test('a camera that keeps failing is asked less and less often', async () => {
  const calls: Record<string, number> = { good: 0, bad: 0 };
  const s = createScheduler({
    intervalMs: 100, maxBackoffMs: 5000,
    run: async (ip) => { calls[ip]++; if (ip === 'bad') throw new Error('no answer'); },
  });
  s.start(['good', 'bad']);
  await sleep(1300);
  s.stop();
  assert.ok(calls.good >= 9, `good=${calls.good}`);
  assert.ok(calls.bad <= 4, `bad=${calls.bad} (waits 200, 400, 800 ms ...)`);
  assert.ok(calls.bad >= 2, `bad=${calls.bad}`);
});

test('stop ends all asking, and start can be used again', async () => {
  let n = 0;
  const s = createScheduler({ intervalMs: 50, run: async () => { n++; } });
  s.start(['a']);
  await sleep(180);
  s.stop();
  const after = n;
  await sleep(200);
  assert.strictEqual(n, after, 'nothing after stop');
  s.start(['a']);
  await sleep(120);
  s.stop();
  assert.ok(n > after, 'runs again after a new start');
});
