import { useCallback, useEffect, useReducer, useRef } from "react";
import { wsUrl } from "./api";
import type {
  ActionRecord,
  Artifact,
  AudioInfo,
  Engines,
  ReasoningRecord,
  ServerEvent,
  Session,
  SessionSettings,
  Utterance,
} from "./protocol";

export type ReasoningEntry = {
  id: string;
  text: string;
  status: "streaming" | "done";
  engine: string;
  model: string;
  trigger: string | null;
  prompt: string | null;
  systemPrompt: string | null;
  input: string | null;
  createdAt: string | null;
  latency_ms: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  pendingActions: number;
};

export type SpeechStatus = "idle" | "synthesizing" | "playing" | "error";

export type SpeechView = {
  status: SpeechStatus;
  id: string | null;
  text: string;
  engine: string;
  model: string;
  voice: string | null;
  language: string | null;
  trigger: string | null;
  durationMs: number | null;
  latencyMs: number | null;
  realtimeFactor: number | null;
  chars: number | null;
  words: number | null;
  error: string | null;
};

export const idleSpeech: SpeechView = {
  status: "idle",
  id: null,
  text: "",
  engine: "",
  model: "",
  voice: null,
  language: null,
  trigger: null,
  durationMs: null,
  latencyMs: null,
  realtimeFactor: null,
  chars: null,
  words: null,
  error: null,
};

export type ActivityKind = "asr" | "reasoning" | "tts" | "action" | "system";

export type ActivityEntry = {
  id: string;
  kind: ActivityKind;
  at: number;
  status: "running" | "done" | "error";
  detail: string;
  latencyMs: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  text?: string | null;
  engine?: string | null;
  model?: string | null;
  voice?: string | null;
  language?: string | null;
  trigger?: string | null;
  source?: string | null;
  chars?: number | null;
  words?: number | null;
  durationMs?: number | null;
  realtimeFactor?: number | null;
};

export type SessionState = {
  loaded: boolean;
  connection: "connecting" | "open" | "closed";
  session: Session | null;
  utterances: Utterance[];
  partial: {
    text: string;
    language: string | null;
    start_ms: number;
    end_ms: number;
  } | null;
  reasoning: ReasoningEntry[];
  actions: ActionRecord[];
  artifacts: Artifact[];
  engines: Engines | null;
  audio: AudioInfo | null;
  status: string;
  level: number;
  speaking: boolean;
  clients: number;
  speech: SpeechView;
  activity: ActivityEntry[];
  lastError: string | null;
};

const initialState: SessionState = {
  loaded: false,
  connection: "connecting",
  session: null,
  utterances: [],
  partial: null,
  reasoning: [],
  actions: [],
  artifacts: [],
  engines: null,
  audio: null,
  status: "idle",
  level: 0,
  speaking: false,
  clients: 0,
  speech: idleSpeech,
  activity: [],
  lastError: null,
};

type Action =
  | { type: "connection"; value: SessionState["connection"] }
  | { type: "event"; event: ServerEvent }
  | { type: "reasoningDeltas"; deltas: { id: string; text: string }[] }
  | { type: "clearError" }
  | { type: "localLevel"; level: number }
  | { type: "speechEnded" }
  | { type: "speechStoppedLocal" }
  | { type: "speechError"; message: string };

function toEntry(record: ReasoningRecord): ReasoningEntry {
  return {
    id: record.id,
    text: record.text,
    status: "done",
    engine: record.engine,
    model: record.model,
    trigger: record.trigger,
    prompt: record.prompt,
    systemPrompt: record.system_prompt ?? null,
    input: record.input ?? null,
    createdAt: record.created_at ?? null,
    latency_ms: record.latency_ms,
    promptTokens: record.prompt_tokens ?? null,
    completionTokens: record.completion_tokens ?? null,
    totalTokens: record.total_tokens ?? null,
    pendingActions: 0,
  };
}

const MAX_ACTIVITY = 60;

function activityAt(iso: string): number {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : Date.now();
}

function upsertActivity(
  activity: ActivityEntry[],
  entry: ActivityEntry,
): ActivityEntry[] {
  return [...activity.filter((item) => item.id !== entry.id), entry].slice(-MAX_ACTIVITY);
}

function patchActivity(
  activity: ActivityEntry[],
  id: string,
  patch: Partial<ActivityEntry>,
): ActivityEntry[] {
  return activity.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

function snapshotActivity(
  utterances: Utterance[],
  reasoning: ReasoningRecord[],
  actions: ActionRecord[],
): ActivityEntry[] {
  const entries: ActivityEntry[] = [
    ...utterances.map((utterance) => ({
      id: utterance.id,
      kind: "asr" as const,
      at: activityAt(utterance.created_at),
      status: "done" as const,
      detail: utterance.text,
      latencyMs: utterance.latency_ms,
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
    })),
    ...reasoning.map((record) => ({
      id: record.id,
      kind: "reasoning" as const,
      at: activityAt(record.created_at),
      status: "done" as const,
      detail: `${record.engine}/${record.model}`,
      latencyMs: record.latency_ms,
      promptTokens: record.prompt_tokens ?? null,
      completionTokens: record.completion_tokens ?? null,
      totalTokens: record.total_tokens ?? null,
    })),
    ...actions.map((action) => ({
      id: action.id,
      kind: "action" as const,
      at: activityAt(action.created_at),
      status: action.status === "proposed" ? ("running" as const) : ("done" as const),
      detail: action.type,
      latencyMs: action.latency_ms ?? null,
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
    })),
  ];
  return entries.sort((a, b) => a.at - b.at).slice(-MAX_ACTIVITY);
}

function reducer(state: SessionState, action: Action): SessionState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: action.value };
    case "clearError":
      return { ...state, lastError: null };
    case "localLevel":
      return { ...state, level: action.level };
    case "speechEnded":
      return { ...state, speech: { ...state.speech, status: "idle" } };
    case "speechStoppedLocal":
      return { ...state, speech: { ...idleSpeech } };
    case "speechError":
      return {
        ...state,
        speech: { ...state.speech, status: "error", error: action.message },
        lastError: action.message,
      };
    case "event":
      break;
    case "reasoningDeltas":
      return {
        ...state,
        reasoning: state.reasoning.map((entry) => {
          const delta = action.deltas.find((item) => item.id === entry.id);
          return delta ? { ...entry, text: entry.text + delta.text } : entry;
        }),
      };
    default:
      return state;
  }

  const event = action.event;
  switch (event.type) {
    case "session.snapshot":
      return {
        ...state,
        loaded: true,
        session: event.session,
        utterances: event.utterances,
        partial: null,
        reasoning: event.reasoning.map(toEntry),
        actions: event.actions,
        artifacts: event.artifacts,
        activity: snapshotActivity(
          event.utterances,
          event.reasoning,
          event.actions,
        ),
        audio: event.audio ?? state.audio,
        status: event.session.status,
        lastError: null,
      };
    case "session.state":
      return {
        ...state,
        status: event.status,
        engines: event.engines,
        session: state.session ? { ...state.session, settings: event.settings } : state.session,
      };
    case "session.settings":
      return {
        ...state,
        engines: event.engines,
        session: state.session ? { ...state.session, settings: event.settings } : state.session,
      };
    case "presence":
      return { ...state, clients: event.clients };
    case "audio.level":
      return { ...state, level: event.rms, speaking: event.speaking };
    case "audio.progress":
      return { ...state, audio: event.audio };
    case "transcript.partial":
      return { ...state, partial: event };
    case "utterance.final":
      return {
        ...state,
        utterances: [...state.utterances, event.utterance],
        partial: null,
        activity: upsertActivity(state.activity, {
          id: event.utterance.id,
          kind: "asr",
          at: activityAt(event.utterance.created_at),
          status: "done",
          detail: event.utterance.text,
          latencyMs: event.utterance.latency_ms,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
        }),
      };
    case "reasoning.start":
      return {
        ...state,
        reasoning: [
          ...state.reasoning,
          {
            id: event.id,
            text: "",
            status: "streaming",
            engine: event.engine,
            model: event.model,
            trigger: event.trigger,
            prompt: null,
            systemPrompt: event.system_prompt ?? null,
            input: event.input ?? null,
            createdAt: new Date().toISOString(),
            latency_ms: null,
            promptTokens: null,
            completionTokens: null,
            totalTokens: null,
            pendingActions: 0,
          },
        ],
        activity: upsertActivity(state.activity, {
          id: event.id,
          kind: "reasoning",
          at: Date.now(),
          status: "running",
          detail: `${event.engine}/${event.model}`,
          latencyMs: null,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
        }),
      };
    case "reasoning.delta":
      return {
        ...state,
        reasoning: state.reasoning.map((entry) =>
          entry.id === event.id ? { ...entry, text: entry.text + event.text } : entry,
        ),
      };
    case "reasoning.final":
      return {
        ...state,
        reasoning: state.reasoning.map((entry) =>
          entry.id === event.reasoning.id
            ? {
                ...entry,
                text: event.reasoning.text,
                status: "done",
                trigger: event.reasoning.trigger,
                prompt: event.reasoning.prompt,
                systemPrompt: event.reasoning.system_prompt ?? null,
                input: event.reasoning.input ?? null,
                createdAt: event.reasoning.created_at ?? null,
                latency_ms: event.reasoning.latency_ms,
                promptTokens: event.reasoning.prompt_tokens ?? null,
                completionTokens: event.reasoning.completion_tokens ?? null,
                totalTokens: event.reasoning.total_tokens ?? null,
                pendingActions: event.pending_actions,
              }
            : entry,
        ),
        activity: patchActivity(state.activity, event.reasoning.id, {
          status: "done",
          latencyMs: event.reasoning.latency_ms,
          promptTokens: event.reasoning.prompt_tokens ?? null,
          completionTokens: event.reasoning.completion_tokens ?? null,
          totalTokens: event.reasoning.total_tokens ?? null,
        }),
      };
    case "reasoning.failed":
      return {
        ...state,
        reasoning: state.reasoning.filter((entry) => entry.id !== event.id),
        activity: patchActivity(state.activity, event.id, {
          status: "error",
          detail: event.message,
        }),
        lastError: event.message,
      };
    case "action.proposed":
      return {
        ...state,
        actions: state.actions.some((item) => item.id === event.action.id)
          ? state.actions
          : [...state.actions, event.action],
        activity: upsertActivity(state.activity, {
          id: event.action.id,
          kind: "action",
          at: activityAt(event.action.created_at),
          status: "running",
          detail: event.action.type,
          latencyMs: null,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
        }),
      };
    case "action.executed": {
      const exists = state.actions.some((item) => item.id === event.action.id);
      return {
        ...state,
        actions: exists
          ? state.actions.map((item) => (item.id === event.action.id ? event.action : item))
          : [...state.actions, event.action],
        activity: patchActivity(state.activity, event.action.id, {
          status: event.action.status === "rejected" ? "error" : "done",
          latencyMs: event.action.latency_ms ?? null,
          detail: event.action.type,
        }),
        artifacts: event.artifact
          ? state.artifacts.some((item) => item.id === event.artifact?.id)
            ? state.artifacts
            : [...state.artifacts, event.artifact]
          : state.artifacts,
      };
    }
    case "asr.status":
      return {
        ...state,
        engines: state.engines
          ? {
              ...state.engines,
              asr: {
                ...state.engines.asr,
                engine: event.engine,
                model: event.model,
                mock: event.engine === "mock",
              },
              notes: event.degraded
                ? [...state.engines.notes, event.reason ?? "ASR degraded"]
                : state.engines.notes,
            }
          : state.engines,
        lastError: event.degraded ? (event.reason ?? state.lastError) : state.lastError,
      };
    case "llm.status":
      return {
        ...state,
        engines: state.engines
          ? {
              ...state.engines,
              llm: {
                ...state.engines.llm,
                engine: event.engine,
                model: event.model,
                mock: event.engine === "mock",
              },
              notes: event.degraded
                ? [...state.engines.notes, event.reason ?? "LLM degraded"]
                : state.engines.notes,
            }
          : state.engines,
        lastError: event.degraded ? (event.reason ?? state.lastError) : state.lastError,
      };
    case "speech.start":
      return {
        ...state,
        speech: {
          status: "synthesizing",
          id: event.id,
          text: event.text,
          engine: event.engine,
          model: event.model,
          voice: event.voice,
          language: event.language,
          trigger: event.trigger,
          durationMs: null,
          latencyMs: null,
          realtimeFactor: null,
          chars: event.chars ?? event.text.length,
          words: event.words ?? event.text.split(/\s+/).filter(Boolean).length,
          error: null,
        },
        activity: upsertActivity(state.activity, {
          id: event.id,
          kind: "tts",
          at: Date.now(),
          status: "running",
          detail: event.voice || event.engine,
          latencyMs: null,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
          text: event.text,
          engine: event.engine,
          model: event.model,
          voice: event.voice,
          language: event.language,
          trigger: event.trigger,
          source: event.source,
          chars: event.chars ?? event.text.length,
          words:
            event.words ??
            event.text.split(/\s+/).filter(Boolean).length,
          durationMs: null,
          realtimeFactor: null,
        }),
      };
    case "speech.final":
      return {
        ...state,
        speech: {
          status: "playing",
          id: event.id,
          text: event.text,
          engine: event.engine,
          model: event.model,
          voice: event.voice,
          language: event.language,
          trigger: event.trigger,
          durationMs: event.duration_ms,
          latencyMs: event.latency_ms ?? null,
          realtimeFactor: event.realtime_factor ?? null,
          chars: event.chars ?? null,
          words: event.words ?? null,
          error: null,
        },
        activity: patchActivity(state.activity, event.id, {
          status: "done",
          latencyMs: event.latency_ms ?? null,
          detail: event.voice || event.engine,
          text: event.text,
          engine: event.engine,
          model: event.model,
          voice: event.voice,
          language: event.language,
          trigger: event.trigger,
          source: event.source,
          chars: event.chars ?? null,
          words: event.words ?? null,
          durationMs: event.duration_ms,
          realtimeFactor: event.realtime_factor ?? null,
        }),
      };
    case "speech.chunk":
      return {
        ...state,
        speech: {
          ...state.speech,
          status: "playing",
          id: event.id,
          engine: event.engine,
          model: event.model,
          voice: event.voice,
          language: event.language,
        },
      };
    case "speech.failed":
      return {
        ...state,
        speech: { ...state.speech, status: "error", error: event.message },
        activity: patchActivity(state.activity, event.id, {
          status: "error",
          detail: event.message,
        }),
        lastError: event.message,
      };
    case "speech.stopped":
      return {
        ...state,
        speech: { ...state.speech, status: "idle" },
        activity: event.id
          ? patchActivity(state.activity, event.id, {
              status: "done",
              detail: `${state.speech.voice || state.speech.engine} · ${event.reason}`,
            })
          : state.activity,
      };
    case "tts.status":
      return {
        ...state,
        engines: state.engines
          ? {
              ...state.engines,
              tts: {
                ...state.engines.tts,
                engine: event.engine,
                model: event.model,
                mock: event.engine === "mock",
                voices: event.voices,
              },
              notes: event.degraded
                ? [...state.engines.notes, event.reason ?? "Voice engine degraded"]
                : state.engines.notes,
            }
          : state.engines,
        lastError: event.degraded ? (event.reason ?? state.lastError) : state.lastError,
      };
    case "warning":
      return {
        ...state,
        lastError: event.message,
        activity: upsertActivity(state.activity, {
          id: `sys-${Date.now()}-${state.activity.length}`,
          kind: "system",
          at: Date.now(),
          status: "error",
          detail: event.message,
          latencyMs: null,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
        }),
      };
    case "error":
      return {
        ...state,
        lastError: event.message,
        activity: upsertActivity(state.activity, {
          id: `sys-${Date.now()}-${state.activity.length}`,
          kind: "system",
          at: Date.now(),
          status: "error",
          detail: event.message,
          latencyMs: null,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
        }),
      };
    case "pong":
      return state;
    default:
      return state;
  }
}

export function useSession(sessionId: string | undefined) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const socketRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<string[]>([]);
  const finalReceivedRef = useRef(false);
  const playNextRef = useRef<() => void>(() => {});

  const stopAudio = useCallback(() => {
    audioQueueRef.current = [];
    finalReceivedRef.current = false;
    const audio = audioRef.current;
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audioRef.current = null;
  }, []);

  const playNext = useCallback(() => {
    const src = audioQueueRef.current.shift();
    if (!src) {
      audioRef.current = null;
      if (finalReceivedRef.current) {
        dispatch({ type: "speechEnded" });
      }
      return;
    }
    const audio = new Audio(src);
    audio.preload = "auto";
    audio.onended = () => playNextRef.current();
    audio.onerror = () => {
      audioQueueRef.current = [];
      audioRef.current = null;
      finalReceivedRef.current = false;
      dispatch({ type: "speechError", message: "Audio playback failed." });
    };
    audioRef.current = audio;
    void audio.play().catch((error: unknown) => {
      audioQueueRef.current = [];
      audioRef.current = null;
      finalReceivedRef.current = false;
      dispatch({
        type: "speechError",
        message:
          error instanceof Error ? error.message : "Audio playback was blocked.",
      });
    });
  }, []);

  useEffect(() => {
    playNextRef.current = playNext;
  }, [playNext]);

  const pendingDeltasRef = useRef<Map<string, string>>(new Map());
  const deltaTimerRef = useRef<number | undefined>(undefined);

  const flushDeltas = useCallback(() => {
    if (deltaTimerRef.current !== undefined) {
      window.clearTimeout(deltaTimerRef.current);
      deltaTimerRef.current = undefined;
    }
    if (!pendingDeltasRef.current.size) return;
    const deltas = Array.from(pendingDeltasRef.current, ([id, text]) => ({
      id,
      text,
    }));
    pendingDeltasRef.current.clear();
    dispatch({ type: "reasoningDeltas", deltas });
  }, []);

  const queueDelta = useCallback(
    (id: string, text: string) => {
      pendingDeltasRef.current.set(
        id,
        (pendingDeltasRef.current.get(id) ?? "") + text,
      );
      if (deltaTimerRef.current === undefined) {
        deltaTimerRef.current = window.setTimeout(flushDeltas, 50);
      }
    },
    [flushDeltas],
  );

  const enqueueAudio = useCallback((mime: string, audio: string) => {
    audioQueueRef.current.push(`data:${mime};base64,${audio}`);
    if (!audioRef.current) playNextRef.current();
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  useEffect(() => {
    if (!sessionId) return;
    let disposed = false;
    let attempt = 0;
    let timer: number | undefined;

    const connect = () => {
      if (disposed) return;
      dispatch({ type: "connection", value: "connecting" });
      const socket = new WebSocket(wsUrl(`/ws/${sessionId}`));
      socketRef.current = socket;

      socket.onopen = () => {
        attempt = 0;
        dispatch({ type: "connection", value: "open" });
      };
      socket.onmessage = (message: MessageEvent) => {
        if (typeof message.data !== "string") return;
        try {
          const event = JSON.parse(message.data) as ServerEvent;
          if (event.type === "reasoning.delta") {
            queueDelta(event.id, event.text);
            return;
          }
          if (event.type === "reasoning.final" || event.type === "reasoning.failed") {
            flushDeltas();
          }
          if (event.type === "speech.start") {
            finalReceivedRef.current = false;
            stopAudio();
          } else if (event.type === "speech.stopped") {
            stopAudio();
          } else if (event.type === "speech.chunk") {
            enqueueAudio(event.mime, event.audio);
          } else if (event.type === "speech.final") {
            finalReceivedRef.current = true;
            enqueueAudio(event.mime, event.audio);
          }
          dispatch({ type: "event", event });
        } catch {
          /* ignore malformed frames */
        }
      };
      socket.onclose = () => {
        stopAudio();
        dispatch({ type: "connection", value: "closed" });
        if (disposed) return;
        attempt = Math.min(attempt + 1, 5);
        timer = window.setTimeout(connect, 400 * 2 ** attempt);
      };
      socket.onerror = () => socket.close();
    };

    connect();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (deltaTimerRef.current !== undefined) {
        window.clearTimeout(deltaTimerRef.current);
        deltaTimerRef.current = undefined;
      }
      pendingDeltasRef.current.clear();
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [sessionId, enqueueAudio, stopAudio, queueDelta, flushDeltas]);

  const send = useCallback((payload: unknown) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }, []);

  const sendAudio = useCallback((pcm: Int16Array) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(pcm.buffer);
    }
  }, []);

  const reason = useCallback(
    (prompt?: string) => send({ type: "control.reason", prompt: prompt ?? null }),
    [send],
  );

  const updateSettings = useCallback(
    (settings: SessionSettings) => send({ type: "control.update_settings", settings }),
    [send],
  );

  const setLocalLevel = useCallback(
    (level: number) => dispatch({ type: "localLevel", level }),
    [],
  );

  const speak = useCallback(
    (request?: { text?: string; reasoning_id?: string }) =>
      send({ type: "control.speak", ...request }),
    [send],
  );

  const stopSpeech = useCallback(() => {
    stopAudio();
    dispatch({ type: "speechStoppedLocal" });
    send({ type: "control.stop_speech" });
  }, [send, stopAudio]);

  const clearError = useCallback(() => dispatch({ type: "clearError" }), []);

  return {
    state,
    sendAudio,
    reason,
    updateSettings,
    setLocalLevel,
    clearError,
    speak,
    stopSpeech,
  };
}
