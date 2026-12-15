import type {
  AsrEvalResult,
  AsrEvalStatus,
  AudioInfo,
  AudioPeaks,
  BenchmarkEvent,
  BenchmarkRecord,
  Engines,
  EstimateResponse,
  EvalEvent,
  EvalFixture,
  EnsembleEvalResponse,
  ModelsResponse,
  ProfileCreatePayload,
  ProfileInfo,
  ProfilesResponse,
  ReasoningEvalEvent,
  ReasoningEvalResult,
  ReasoningFixture,
  Session,
  SessionSettings,
  Snapshot,
  SystemResponse,
  TokenUsage,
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
    const fallback = `${response.status} ${response.statusText}`;
    let detail = fallback;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (body.detail !== undefined) detail = formatApiError(body.detail, fallback);
    } catch {
      /* not JSON */
    }
    throw new Error(detail);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export type ModelPullEvent =
  | {
      type: "progress";
      model: string;
      status?: string;
      digest?: string;
      total?: number;
      completed?: number;
    }
  | { type: "done"; model: string; models: string[] }
  | { type: "error"; detail: string };

export type ModelCapabilities = {
  model: string;
  available: boolean;
  capabilities: string[];
  vision: boolean;
  audio: boolean;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
};

export type ChatPreviewEvent =
  | { type: "start"; engine: string; model: string }
  | { type: "delta"; text: string }
  | {
      type: "done";
      elapsed_ms: number;
      first_token_ms: number | null;
      usage: TokenUsage | null;
    }
  | { type: "error"; detail: string };

export type TranscribePreviewResult = {
  text: string;
  language: string | null;
  engine: string;
  model: string;
  latency_ms: number;
  audio_ms: number;
  realtime_factor: number | null;
  chars: number;
  words: number;
};

export type SpeakPreviewResult = {
  engine: string;
  model: string;
  voice: string | null;
  mime: string;
  duration_ms: number;
  latency_ms: number;
  realtime_factor: number | null;
  chars: number;
  words: number;
  audio: string;
};

export function formatApiError(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail.trim() || fallback;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const record = item as { loc?: unknown; msg?: unknown; message?: unknown };
          const loc = Array.isArray(record.loc) ? record.loc.join(".") : "";
          const message =
            typeof record.msg === "string"
              ? record.msg
              : typeof record.message === "string"
                ? record.message
                : "";
          if (message) return loc ? `${loc}: ${message}` : message;
        }
        try {
          return JSON.stringify(item);
        } catch {
          return "";
        }
      })
      .filter(Boolean);
    return parts.join("; ") || fallback;
  }
  if (detail && typeof detail === "object") {
    const record = detail as { message?: unknown; error?: unknown; detail?: unknown };
    if (typeof record.message === "string") return record.message;
    if (typeof record.error === "string") return record.error;
    if (record.detail !== undefined) return formatApiError(record.detail, fallback);
    try {
      return JSON.stringify(detail) || fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

async function readError(response: Response): Promise<string> {
  const fallback = `${response.status} ${response.statusText}`;
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (body.detail !== undefined) return formatApiError(body.detail, fallback);
  } catch {
    /* not JSON */
  }
  return fallback;
}

async function streamEvents<T extends { type: string }>(
  response: Response,
  onEvent: (event: T) => void,
): Promise<void> {
  if (!response.body) throw new Error("Streaming is not supported by this browser");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handle = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as T;
    if (event.type === "error") {
      throw new Error(
        formatApiError((event as { detail?: unknown }).detail, "Stream error"),
      );
    }
    onEvent(event);
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n");
      while (index >= 0) {
        handle(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    handle(buffer);
  } finally {
    reader.releaseLock();
  }
}

export const api = {
  health: () =>
    request<{ status: string; version: string; engines: Engines }>("/api/health"),
  models: () => request<ModelsResponse>("/api/models"),
  modelCapabilities: (model: string) =>
    request<ModelCapabilities>(
      `/api/models/capabilities?model=${encodeURIComponent(model)}`,
    ),
  chatModel: async (
    model: string,
    messages: ChatMessage[],
    onEvent: (event: ChatPreviewEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${base}/api/models/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages }),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    await streamEvents(response, onEvent);
  },
  transcribeSample: async (
    model: string,
    pcm: Int16Array,
    language?: string | null,
    signal?: AbortSignal,
    engine?: string,
  ): Promise<TranscribePreviewResult> => {
    const params = new URLSearchParams({ model });
    if (language) params.set("language", language);
    if (engine) params.set("engine", engine);
    const response = await fetch(`${base}/api/models/transcribe?${params}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: pcm.slice().buffer,
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    return (await response.json()) as TranscribePreviewResult;
  },
  speakSample: (text: string, voice?: string | null, language?: string | null) =>
    request<SpeakPreviewResult>("/api/models/speak", {
      method: "POST",
      body: JSON.stringify({ text, voice, language }),
    }),
  asrEvalFixtures: () => request<EvalFixture[]>("/api/eval/asr/fixtures"),
  asrEvalStatus: () => request<AsrEvalStatus>("/api/eval/asr/status"),
  asrEval: async (): Promise<AsrEvalResult | null> => {
    const response = await fetch(`${base}/api/eval/asr`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(await readError(response));
    return (await response.json()) as AsrEvalResult;
  },
  runAsrEval: async (
    models: string[],
    onEvent: (event: EvalEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${base}/api/eval/asr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ models }),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    await streamEvents(response, onEvent);
  },
  asrEnsemble: () => request<EnsembleEvalResponse>("/api/eval/asr/ensemble"),
  asrEnsembleSelection: (models: string[], primary?: string | null) =>
    request<EnsembleEvalResponse>("/api/eval/asr/ensemble", {
      method: "POST",
      body: JSON.stringify({ models, primary: primary ?? null }),
    }),
  fixtureAudioUrl: (id: string) =>
    `${base}/api/eval/asr/fixtures/${encodeURIComponent(id)}/audio`,
  fixtureThumbnailUrl: (id: string) =>
    `${base}/api/eval/asr/fixtures/${encodeURIComponent(id)}/thumbnail`,
  reasoningEvalFixtures: () => request<ReasoningFixture[]>("/api/eval/reasoning/fixtures"),
  reasoningEval: async (): Promise<ReasoningEvalResult | null> => {
    const response = await fetch(`${base}/api/eval/reasoning`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(await readError(response));
    return (await response.json()) as ReasoningEvalResult;
  },
  runReasoningEval: async (
    models: string[],
    onEvent: (event: ReasoningEvalEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${base}/api/eval/reasoning`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ models }),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    await streamEvents(response, onEvent);
  },
  pullModel: async (
    model: string,
    onEvent: (event: ModelPullEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${base}/api/models/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    await streamEvents(response, onEvent);
  },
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
    sessions?: number;
    recording_hours?: number;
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
  audioUrl: (id: string, version?: number | string, download = false) => {
    const params = new URLSearchParams();
    if (version !== undefined) params.set("v", String(version));
    if (download) params.set("download", "true");
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return `${base}/api/sessions/${id}/audio${suffix}`;
  },
  audioClipUrl: (id: string, startMs: number, endMs: number) => {
    const params = new URLSearchParams({
      start_ms: String(Math.max(0, Math.round(startMs))),
      end_ms: String(Math.max(0, Math.round(endMs))),
    });
    return `${base}/api/sessions/${id}/audio/clip?${params.toString()}`;
  },
  fetchAudioClip: async (
    id: string,
    startMs: number,
    endMs: number,
    signal?: AbortSignal,
  ): Promise<Blob> => {
    const params = new URLSearchParams({
      start_ms: String(Math.max(0, Math.round(startMs))),
      end_ms: String(Math.max(0, Math.round(endMs))),
    });
    const response = await fetch(`${base}/api/sessions/${id}/audio/clip?${params}`, {
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    return response.blob();
  },
  audioInfo: (id: string) => request<AudioInfo>(`/api/sessions/${id}/audio/info`),
  audioPeaks: (
    id: string,
    buckets = 800,
    version?: number | string,
    range?: { startMs: number; endMs: number },
  ) => {
    const params = new URLSearchParams({ buckets: String(buckets) });
    if (version !== undefined) params.set("v", String(version));
    if (range) {
      params.set("start_ms", String(Math.max(0, Math.round(range.startMs))));
      params.set("end_ms", String(Math.max(1, Math.round(range.endMs))));
    }
    return request<AudioPeaks>(`/api/sessions/${id}/audio/peaks?${params.toString()}`);
  },
  listBenchmarks: (id: string) =>
    request<BenchmarkRecord[]>(`/api/sessions/${id}/benchmarks`),
  benchmark: async (
    id: string,
    payload: {
      models: string[];
      language?: string | null;
      reference?: string | null;
    },
    onEvent: (event: BenchmarkEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${base}/api/sessions/${id}/benchmark`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok) throw new Error(await readError(response));
    await streamEvents(response, onEvent);
  },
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
  EvalEvent,
  EvalFixture,
  ModelsResponse,
  ProfileInfo,
  Session,
  Snapshot,
  SystemResponse,
  Utterance,
};
