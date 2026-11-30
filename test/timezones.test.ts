import test from 'node:test';
import assert from 'node:assert';
import { TIMEZONES, isKnownTimezone, suggestTimezone, timezoneLabel } from '../src/shared/timezones';

test('the camera list has 74 zones, each with an offset, and includes India', () => {
  assert.strictEqual(TIMEZONES.length, 74);
  assert.ok(TIMEZONES.every(([v, o]) => v.length > 3 && /^[+-]\d\d:\d\d$/.test(o)));
  assert.strictEqual(isKnownTimezone('Asia/Calcutta'), true);
  assert.strictEqual(isKnownTimezone('Asia/Kolkata'), false, 'the camera spells it Calcutta');
  assert.strictEqual(timezoneLabel(['Asia/Calcutta', '+05:30']), '(UTC+05:30) Asia/Calcutta');
});

test('suggestTimezone picks this computer\'s zone, with the camera\'s spelling', () => {
  assert.strictEqual(suggestTimezone(330, 'Asia/Kolkata'), 'Asia/Calcutta');
  assert.strictEqual(suggestTimezone(330, 'Asia/Calcutta'), 'Asia/Calcutta');
  assert.strictEqual(suggestTimezone(540, 'Asia/Tokyo'), 'Asia/Tokyo');
});

test('suggestTimezone falls back to a zone with the same offset, then to the first zone', () => {
  assert.strictEqual(suggestTimezone(330, 'Some/Unknown'), 'Asia/Calcutta');
  assert.strictEqual(suggestTimezone(330), 'Asia/Calcutta');
  const west = suggestTimezone(-480);
  assert.strictEqual(TIMEZONES.find(([v]) => v === west)?.[1], '-08:00');
  assert.strictEqual(suggestTimezone(7 * 60 + 7), TIMEZONES[0][0], 'no zone has this offset');
});
