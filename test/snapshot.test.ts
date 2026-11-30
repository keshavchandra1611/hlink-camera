import test from 'node:test';
import assert from 'node:assert';
import { SNAPSHOT_INTERVAL_MS, formatStamp, nextDelay } from '../src/renderer/lib/snapshot';

test('the capture interval is 3 seconds', () => {
  assert.strictEqual(SNAPSHOT_INTERVAL_MS, 3000);
});

test('formatStamp prints local time as YYYY-MM-DD HH:mm:ss with zero padding', () => {
  const ms = new Date(2026, 10, 30, 7, 5, 9).getTime(); // local 2026-11-30 07:05:09
  assert.strictEqual(formatStamp(ms), '2026-11-30 07:05:09');
  assert.strictEqual(formatStamp(new Date(2027, 0, 2, 23, 59, 0).getTime()), '2027-01-02 23:59:00');
});

test('nextDelay keeps pictures 3 s apart and never goes negative', () => {
  assert.strictEqual(nextDelay(1000, 1200), 2800); // request took 200 ms
  assert.strictEqual(nextDelay(1000, 1000), 3000);
  assert.strictEqual(nextDelay(1000, 9000), 0); // a very slow request: ask again at once
});
