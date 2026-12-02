import {
  AppSettings,
  BodyPosition,
  BootstrapPayload,
  ClientCommand,
  DailyScoreboard,
  HealthPayload,
  Language,
  MuscleGameId,
  PatientProfile,
  ServerEvent,
  SessionRecord,
  SessionType,
  SimulatorScenario,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body}`);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => requestJson<HealthPayload>('/api/health'),
  bootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),
  scoreboard: () => requestJson<DailyScoreboard>('/api/scoreboard'),
  scanSensors: () => requestJson<{ ok: boolean }>('/api/sensors/scan', { method: 'POST' }),
  reconnectSensors: () =>
    requestJson<{ ok: boolean }>('/api/sensors/reconnect', { method: 'POST' }),
  setSensorRole: (device_id: string, position: BodyPosition) =>
    requestJson<{ ok: boolean }>('/api/sensors/role', {
      method: 'POST',
      body: JSON.stringify({ device_id, position }),
    }),
  identifySensor: (device_id: string, seconds = 3) =>
    requestJson<{ ok: boolean }>('/api/sensors/identify', {
      method: 'POST',
      body: JSON.stringify({ device_id, seconds }),
    }),
  startCalibration: () =>
    requestJson<{ ok: boolean }>('/api/calibration/start', { method: 'POST' }),
  cancelCalibration: () =>
    requestJson<{ ok: boolean }>('/api/calibration/cancel', { method: 'POST' }),
  startSession: (session_type: SessionType, config: Record<string, unknown> = {}) =>
    requestJson<{ ok: boolean }>('/api/session/start', {
      method: 'POST',
      body: JSON.stringify({ session_type, config }),
    }),
  startMuscleGame: (game_id: MuscleGameId, level = 0, manual_mode = false) =>
    requestJson<{ ok: boolean }>('/api/session/start-game', {
      method: 'POST',
      body: JSON.stringify({ game_id, level, manual_mode }),
    }),
  pauseSession: () => requestJson<{ ok: boolean }>('/api/session/pause', { method: 'POST' }),
  resumeSession: () => requestJson<{ ok: boolean }>('/api/session/resume', { method: 'POST' }),
  stopSession: () =>
    requestJson<{ ok: boolean; session: SessionRecord | null }>('/api/session/stop', {
      method: 'POST',
    }),
  setSimulator: (scenario: SimulatorScenario) =>
    requestJson<{ ok: boolean; scenario: SimulatorScenario }>('/api/simulator', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    }),
  listSessions: (limit = 50) =>
    requestJson<{ sessions: SessionRecord[] }>(`/api/sessions?limit=${limit}`),
  getSession: (id: string) =>
    requestJson<{ session: SessionRecord; gait_metrics: unknown[] }>(`/api/sessions/${id}`),
  updateSettings: (settings: AppSettings) =>
    requestJson<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  upsertProfile: (payload: {
    id?: string;
    full_name: string;
    height_cm: number;
    shank_length_cm?: number | null;
    daily_step_goal: number;
    language: Language;
  }) =>
    requestJson<{ profile: PatientProfile }>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

/**
 * Self-healing WebSocket connection to the local Rust StepD Box engine.
 */
export class StepdSocket {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectDelayMs = 500;
  private timer: number | null = null;

  constructor(
    private readonly onEvent: (ev: ServerEvent) => void,
    private readonly onStatus: (connected: boolean) => void
  ) {}

  connect(): void {
    this.closed = false;
    this.openSocket();
  }

  disconnect(): void {
    this.closed = true;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  send(cmd: ClientCommand): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
    }
  }

  private openSocket(): void {
    if (this.closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectDelayMs = 500;
      this.onStatus(true);
    };

    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data as string) as ServerEvent;
        this.onEvent(parsed);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      this.onStatus(false);
      if (!this.closed) {
        this.timer = window.setTimeout(() => {
          this.reconnectDelayMs = Math.min(4000, Math.round(this.reconnectDelayMs * 1.5));
          this.openSocket();
        }, this.reconnectDelayMs);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }
}
