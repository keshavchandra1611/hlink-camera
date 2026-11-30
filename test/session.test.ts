import test from 'node:test';
import assert from 'node:assert';
import { SessionStore } from '../src/renderer/lib/session';
import { byIp, isIdentifiedCamera } from '../src/renderer/lib/cameras';

const blob = (s = 'x') => new Blob([s]);

test('SessionStore keeps the latest picture per camera and counts them', () => {
  const s = new SessionStore();
  assert.strictEqual(s.get('10.0.0.1'), undefined);
  s.setPicture('10.0.0.1', blob('a'), 1000);
  s.setPicture('10.0.0.1', blob('b'), 4000);
  s.setPicture('10.0.0.2', blob('c'), 2000);
  assert.strictEqual(s.get('10.0.0.1')?.picture?.count, 2);
  assert.strictEqual(s.get('10.0.0.1')?.picture?.capturedAt, 4000);
  assert.strictEqual(s.get('10.0.0.2')?.picture?.count, 1);
});

test('an error keeps the old picture, and the next picture clears the error', () => {
  const s = new SessionStore();
  s.setPicture('10.0.0.1', blob(), 1000);
  s.setError('10.0.0.1', 'timed out');
  assert.strictEqual(s.get('10.0.0.1')?.error, 'timed out');
  assert.ok(s.get('10.0.0.1')?.picture, 'old picture stays');
  s.setPicture('10.0.0.1', blob(), 4000);
  assert.strictEqual(s.get('10.0.0.1')?.error, undefined);
  s.setError('10.0.0.9', 'no answer');
  assert.strictEqual(s.get('10.0.0.9')?.picture, undefined);
});

test('subscribe is told about changes to that camera only, and can stop listening', () => {
  const s = new SessionStore();
  let a = 0, b = 0;
  const offA = s.subscribe('10.0.0.1', () => a++);
  s.subscribe('10.0.0.2', () => b++);
  s.setPicture('10.0.0.1', blob(), 1);
  s.setError('10.0.0.1', 'x');
  assert.deepStrictEqual([a, b], [2, 0]);
  offA();
  s.setPicture('10.0.0.1', blob(), 2);
  assert.strictEqual(a, 2);
});

test('clear forgets every picture and tells the listeners', () => {
  const s = new SessionStore();
  let n = 0;
  s.subscribe('10.0.0.1', () => n++);
  s.setPicture('10.0.0.1', blob(), 1); // n = 1
  s.clear();
  assert.strictEqual(n, 2);
  assert.strictEqual(s.get('10.0.0.1'), undefined);
});

test('summary counts cameras that answer and all pictures received', () => {
  const s = new SessionStore();
  s.setPicture('10.0.0.1', blob(), 1);
  s.setPicture('10.0.0.1', blob(), 2);
  s.setPicture('10.0.0.2', blob(), 1);
  s.setError('10.0.0.2', 'failed now');
  s.setError('10.0.0.3', 'never answered');
  assert.deepStrictEqual(s.summary(['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4']), { answering: 1, total: 4, pictures: 3 });
});

test('byIp sorts by number and isIdentifiedCamera needs an ID or the hds source', () => {
  assert.deepStrictEqual(['10.0.0.10', '10.0.0.9', '9.9.9.9'].sort(byIp), ['9.9.9.9', '10.0.0.9', '10.0.0.10']);
  assert.strictEqual(isIdentifiedCamera({ ip: '1.1.1.1', sources: ['rtsp'] }), false);
  assert.strictEqual(isIdentifiedCamera({ ip: '1.1.1.1', sources: ['rtsp'], uid: 'SSAU-1' }), true);
  assert.strictEqual(isIdentifiedCamera({ ip: '1.1.1.1', sources: ['hds'] }), true);
});
