// The pictures of this session: latest one per camera, held in memory only (never written to disk).
// Closing the app, or pressing "Clear session", throws them away.

export interface PictureEntry {
  blob: Blob;
  /** when the app received it (milliseconds since 1970) */
  capturedAt: number;
  /** how many pictures this camera has sent this session */
  count: number;
}

export interface TileState {
  picture?: PictureEntry;
  /** the latest problem, if the last attempt failed (the old picture, if any, stays) */
  error?: string;
}

export class SessionStore {
  private map = new Map<string, TileState>();
  private subs = new Map<string, Set<() => void>>();

  get(ip: string): TileState | undefined {
    return this.map.get(ip);
  }

  setPicture(ip: string, blob: Blob, capturedAt: number): void {
    const count = (this.map.get(ip)?.picture?.count ?? 0) + 1;
    this.map.set(ip, { picture: { blob, capturedAt, count } });
    this.notify(ip);
  }

  setError(ip: string, error: string): void {
    this.map.set(ip, { picture: this.map.get(ip)?.picture, error });
    this.notify(ip);
  }

  /** Forget every picture of the session. */
  clear(): void {
    const ips = [...this.map.keys()];
    this.map.clear();
    ips.forEach((ip) => this.notify(ip));
  }

  /** Calls `cb` whenever this camera's entry changes. Returns the function that stops listening. */
  subscribe(ip: string, cb: () => void): () => void {
    let set = this.subs.get(ip);
    if (!set) { set = new Set(); this.subs.set(ip, set); }
    set.add(cb);
    return () => { set.delete(cb); };
  }

  /** How many of these cameras currently give pictures, and how many pictures were received in all. */
  summary(ips: string[]): { answering: number; total: number; pictures: number } {
    let answering = 0;
    let pictures = 0;
    for (const ip of ips) {
      const st = this.map.get(ip);
      if (st?.picture && !st.error) answering++;
      pictures += st?.picture?.count ?? 0;
    }
    return { answering, total: ips.length, pictures };
  }

  private notify(ip: string): void {
    this.subs.get(ip)?.forEach((cb) => cb());
  }
}
