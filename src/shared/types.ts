// Types shared by the main process, the preload bridge and the React window.

export type ThemeMode = 'system' | 'light' | 'dark';

export interface BleDevice {
  deviceId: string;
  deviceName: string;
}

export interface HdsDevice {
  uid: string;
  ip: string;
  mac: string;
  name: string;
  version: string;
}

export interface DiscoveredCamera {
  ip: string;
  sources: string[];
  name?: string;
  uid?: string;
}

export interface DiscoveryResult {
  cameras: DiscoveredCamera[];
  error?: string;
}

/** The camera the user picked, remembered by ID because its IP can change. */
export interface SavedCamera {
  uid: string;
  ip: string;
  name: string;
}

export type StreamState = 'connecting' | 'live' | 'reconnecting' | 'error' | 'auth-required';

export interface StreamStatus {
  state: StreamState;
  message?: string;
  port?: number;
  token?: string;
}

export interface VideoStream {
  chn: number;
  width: number;
  height: number;
  bps: number;
  fps: number;
  gop: number;
  /** 0 = CBR, 1 = VBR */
  brmode: number;
  imagegrade: number;
}

export interface VideoSettings {
  videomode: string;
  /** P = 50 Hz, N = 60 Hz */
  vinorm: string;
  profile: number;
  stream1: VideoStream;
  stream2: VideoStream;
}

export type StreamEdit = Pick<VideoStream, 'bps' | 'fps' | 'gop' | 'brmode' | 'imagegrade'>;

export interface SetVideoRequest {
  ip?: string;
  stream1?: StreamEdit;
  stream2?: StreamEdit;
  profile?: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface GetVideoValue {
  ip: string;
  video: VideoSettings;
  profiles: string[];
}

export interface HdsFindResult {
  device: HdsDevice | null;
  rounds: number;
  cancelled: boolean;
}

/** Everything the window may ask the main process to do (exposed as window.api). */
export interface Api {
  ping(): Promise<string>;
  ble: {
    devices(): Promise<BleDevice[]>;
    choose(deviceId: string): Promise<boolean>;
    cancel(): Promise<void>;
  };
  theme: {
    get(): Promise<ThemeMode>;
    set(mode: ThemeMode): Promise<ThemeMode>;
  };
  camera: {
    getVideo(ip?: string): Promise<Result<GetVideoValue>>;
    setVideo(payload: SetVideoRequest): Promise<Result<{ replies: string[] }>>;
  };
  hds: {
    find(uid: string, totalMs?: number): Promise<HdsFindResult>;
    cancel(): Promise<void>;
    onRound(cb: (info: { round: number }) => void): void;
  };
  discovery: {
    run(): Promise<DiscoveryResult>;
  };
  stream: {
    start(ip: string): Promise<void>;
    stop(): Promise<void>;
    onStatus(cb: (status: StreamStatus) => void): void;
  };
  settings: {
    get<T = unknown>(key: string): Promise<T | undefined | null>;
    set(key: string, value: unknown): Promise<void>;
    setCredentials(user: string, pass: string): Promise<void>;
    getCredentials(): Promise<{ user: string; pass: string } | null>;
    clear(): Promise<void>;
  };
}
