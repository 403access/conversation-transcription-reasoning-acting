import { useCallback, useEffect, useReducer, useRef } from "react";
import { wsUrl } from "./api";
import type {
  ActionRecord,
  Artifact,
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
  latency_ms: number | null;
  pendingActions: number;
};

export type SessionState = {
  loaded: boolean;
  connection: "connecting" | "open" | "closed";
  session: Session | null;
  utterances: Utterance[];
  reasoning: ReasoningEntry[];
  actions: ActionRecord[];
  artifacts: Artifact[];
  engines: Engines | null;
  status: string;
  level: number;
  speaking: boolean;
  clients: number;
  lastError: string | null;
};

const initialState: SessionState = {
  loaded: false,
  connection: "connecting",
  session: null,
  utterances: [],
  reasoning: [],
  actions: [],
  artifacts: [],
  engines: null,
  status: "idle",
  level: 0,
  speaking: false,
  clients: 0,
  lastError: null,
};

type Action =
  | { type: "connection"; value: SessionState["connection"] }
  | { type: "event"; event: ServerEvent }
  | { type: "clearError" }
  | { type: "localLevel"; level: number };

function toEntry(record: ReasoningRecord): ReasoningEntry {
  return {
    id: record.id,
    text: record.text,
    status: "done",
    engine: record.engine,
    model: record.model,
    latency_ms: record.latency_ms,
    pendingActions: 0,
  };
}

function reducer(state: SessionState, action: Action): SessionState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: action.value };
    case "clearError":
      return { ...state, lastError: null };
    case "localLevel":
      return { ...state, level: action.level };
    case "event":
      break;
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
        reasoning: event.reasoning.map(toEntry),
        actions: event.actions,
        artifacts: event.artifacts,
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
    case "utterance.final":
      return { ...state, utterances: [...state.utterances, event.utterance] };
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
            latency_ms: null,
            pendingActions: 0,
          },
        ],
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
                latency_ms: event.reasoning.latency_ms,
                pendingActions: event.pending_actions,
              }
            : entry,
        ),
      };
    case "reasoning.failed":
      return {
        ...state,
        reasoning: state.reasoning.filter((entry) => entry.id !== event.id),
        lastError: event.message,
      };
    case "action.proposed":
      return {
        ...state,
        actions: state.actions.some((item) => item.id === event.action.id)
          ? state.actions
          : [...state.actions, event.action],
      };
    case "action.executed": {
      const exists = state.actions.some((item) => item.id === event.action.id);
      return {
        ...state,
        actions: exists
          ? state.actions.map((item) => (item.id === event.action.id ? event.action : item))
          : [...state.actions, event.action],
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
    case "warning":
      return { ...state, lastError: event.message };
    case "error":
      return { ...state, lastError: event.message };
    case "pong":
      return state;
    default:
      return state;
  }
}

export function useSession(sessionId: string | undefined) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const socketRef = useRef<WebSocket | null>(null);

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
          dispatch({ type: "event", event: JSON.parse(message.data) as ServerEvent });
        } catch {
          /* ignore malformed frames */
        }
      };
      socket.onclose = () => {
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
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [sessionId]);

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

  const clearError = useCallback(() => dispatch({ type: "clearError" }), []);

  return { state, sendAudio, reason, updateSettings, setLocalLevel, clearError };
}
