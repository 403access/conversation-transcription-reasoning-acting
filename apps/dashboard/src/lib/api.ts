import type {
  Engines,
  EstimateResponse,
  ModelsResponse,
  ProfileCreatePayload,
  ProfileInfo,
  ProfilesResponse,
  Session,
  SessionSettings,
  Snapshot,
  SystemResponse,
  Utterance,
} from "./protocol";

const base = (import.meta.env.VITE_CORE_URL as string | undefined) ?? "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      /* not JSON */
    }
    throw new Error(detail);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  health: () =>
    request<{ status: string; version: string; engines: Engines }>("/api/health"),
  models: () => request<ModelsResponse>("/api/models"),
  profiles: () => request<ProfilesResponse>("/api/profiles"),
  createProfile: (payload: ProfileCreatePayload) =>
    request<ProfileInfo>("/api/profiles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteProfile: (id: string) =>
    request<void>(`/api/profiles/${id}`, { method: "DELETE" }),
  system: () => request<SystemResponse>("/api/system"),
  estimate: (payload: {
    asr_engine: string;
    asr_model: string;
    llm_engine: string;
    llm_model: string;
    reasoning_enabled: boolean;
    num_ctx: number;
    tts_engine: string;
  }) =>
    request<EstimateResponse>("/api/resources/estimate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listSessions: () => request<Session[]>("/api/sessions"),
  createSession: (payload: {
    title?: string;
    profile?: string;
    settings?: Partial<SessionSettings>;
  }) =>
    request<Session>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getSession: (id: string) => request<Snapshot>(`/api/sessions/${id}`),
  patchSession: (id: string, payload: { title?: string; settings?: SessionSettings }) =>
    request<Session>(`/api/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteSession: (id: string) =>
    request<void>(`/api/sessions/${id}`, { method: "DELETE" }),
  reason: (id: string, prompt?: string) =>
    request<{ status: string }>(`/api/sessions/${id}/reason`, {
      method: "POST",
      body: JSON.stringify({ prompt: prompt ?? null }),
    }),
  exportUrl: (id: string) => `${base}/api/sessions/${id}/export`,
};

export function wsUrl(path: string): string {
  const explicit = import.meta.env.VITE_CORE_URL as string | undefined;
  if (explicit) return `${explicit.replace(/^http/, "ws")}${path}`;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

export type {
  Engines,
  EstimateResponse,
  ModelsResponse,
  ProfileInfo,
  Session,
  Snapshot,
  SystemResponse,
  Utterance,
};
