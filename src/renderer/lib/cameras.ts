import type { DiscoveredCamera } from '../../shared/types';

/** A camera that answered with its own ID (as opposed to some device that only has a video port open). */
export const isIdentifiedCamera = (c: DiscoveredCamera): boolean => Boolean(c.uid) || c.sources.includes('hds');

/** Orders dotted IP addresses by number (so .9 comes before .10). */
export function byIp(a: string, b: string): number {
  const n = (s: string) => s.split('.').reduce((acc, p) => acc * 256 + Number(p), 0);
  return n(a) - n(b);
}
