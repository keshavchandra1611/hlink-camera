// Dropdown choices for the camera settings, each value rated for reading a notebook.
// Marks: ★ best or recommended, ✓ good, ~ ok, ✗ bad.
export type Kind = 'bps1' | 'bps2' | 'fps' | 'gop' | 'grade';
type Rating = [mark: string, note: string];

export const CHOICES: Record<Kind, number[]> = {
  bps1: [512, 768, 1024, 1280, 1536, 2048, 2560, 3072, 4096, 5120, 6144],
  bps2: [128, 256, 384, 512, 768, 1024, 1536, 2048],
  fps: Array.from({ length: 20 }, (_, i) => i + 1),
  gop: [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 160, 200, 250, 300],
  grade: [1, 2, 3, 4, 5, 6],
};

const GRADE: Record<number, Rating> = {
  1: ['★', 'best'], 2: ['✓', 'very good'], 3: ['✓', 'good'], 4: ['~', 'ok'], 5: ['✗', 'poor'], 6: ['✗', 'worst'],
};

export const RATE: Record<Kind, (v: number) => Rating> = {
  bps1: (v) => (v < 1024 ? ['✗', 'too low, blurry text'] : v < 2048 ? ['~', 'low, text may blur'] : v < 3072 ? ['✓', 'good'] : v === 3072 ? ['★', 'recommended'] : v === 4096 ? ['★', 'best quality'] : ['~', 'very high, heavy on Wi-Fi']),
  bps2: (v) => (v < 256 ? ['✗', 'too low'] : v < 384 ? ['~', 'low'] : v <= 512 ? ['★', 'recommended for grid'] : v <= 1024 ? ['✓', 'good'] : ['~', 'more than a grid needs']),
  fps: (v) => (v < 5 ? ['✗', 'choppy'] : v < 10 ? ['~', 'slow, fine for a still page'] : v < 15 ? ['✓', 'good, saves Wi-Fi'] : v < 20 ? ['✓', 'smooth'] : ['★', 'smoothest (max)']),
  gop: (v) => (v < 10 ? ['✗', 'wasteful, uses more data'] : v < 20 ? ['✓', 'fast start, more data'] : v === 20 ? ['★', 'recommended, starts in ~1 s'] : v <= 40 ? ['✓', `starts in ~${Math.round(v / 20)}–${Math.round(v / 10)} s`] : v <= 60 ? ['~', 'starts in 2–3 s'] : ['✗', `slow start (~${Math.round(v / 20)} s)`]),
  grade: (v) => GRADE[v] ?? ['~', ''],
};

const UNIT: Record<Kind, string> = { bps1: 'kbps', bps2: 'kbps', fps: 'fps', gop: 'frames', grade: '' };

export function label(kind: Kind, v: number): string {
  const [mark, note] = RATE[kind](v);
  return `${v}${UNIT[kind] ? ` ${UNIT[kind]}` : ''}  ${mark} ${note}`.trim();
}

/** The list for a dropdown. The camera's current value is always included, even if it is not a usual choice. */
export function valuesFor(kind: Kind, current: number): number[] {
  return [...new Set([...CHOICES[kind], current])].sort((a, b) => a - b);
}
