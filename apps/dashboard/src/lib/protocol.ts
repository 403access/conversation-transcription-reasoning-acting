export type EngineInfo = {
  engine: string;
  model: string;
  local: boolean;
  mock: boolean;
};

export type Engines = {
  asr: EngineInfo;
  llm: EngineInfo;
  notes: string[];
  ollama_models?: string[];
};

export type ModelsResponse = Engines & {
  asr_models: string[];
  llm_suggestions: string[];
  asr_languages: (string | null)[];
};

export type SessionSettings = {
  profile: string;
  asr_engine: "auto" | "faster-whisper" | "mock";
  asr_model: string;
  asr_language: string | null;
  llm_engine: "auto" | "ollama" | "mock";
  llm_model: string;
  reasoning_enabled: boolean;
  auto_reason: boolean;
  reason_every: number;
  reason_debounce_ms: number;
  context_utterances: number;
  system_prompt: string;
};

export type PipelineMode = "realtime" | "digest" | "assist" | "capture";

export type ProfileInfo = {
  id: string;
  name: string;
  name_de: string;
  tagline: string;
  tagline_de: string;
  description: string;
  description_de: string;
  pipeline: PipelineMode;
  tags: string[];
  requirements: string[];
  stack: {
    asr_engine: string;
    asr_model: string;
    asr_language: string | null;
    llm_engine: string;
    llm_model: string;
  };
  pipeline_config: {
    reasoning_enabled: boolean;
    auto_reason: boolean;
    reason_every: number;
    reason_debounce_ms: number;
    context_utterances: number;
  };
  available: boolean;
  missing: string[];
};

export type ProfilesResponse = {
  default: string;
  profiles: ProfileInfo[];
};

export type Session = {
  id: string;
  title: string;
  status: string;
  settings: SessionSettings;
  created_at: string;
  updated_at: string;
  utterance_count?: number;
  reasoning_count?: number;
  action_count?: number;
};

export type Utterance = {
  id: string;
  session_id: string;
  text: string;
  start_ms: number;
  end_ms: number;
  language: string | null;
  latency_ms: number;
  created_at: string;
};

export type ReasoningRecord = {
  id: string;
  session_id: string;
  trigger: string | null;
  prompt: string | null;
  text: string;
  engine: string;
  model: string;
  latency_ms: number;
  created_at: string;
};

export type ActionRecord = {
  id: string;
  session_id: string;
  reasoning_id: string | null;
  type: string;
  payload: Record<string, unknown>;
  status: string;
  result: Record<string, unknown> | string | null;
  created_at: string;
};

export type Artifact = {
  id: string;
  session_id: string;
  kind: string;
  payload: Record<string, unknown>;
  action_id: string | null;
  created_at: string;
};

export type Snapshot = {
  session: Session;
  utterances: Utterance[];
  reasoning: ReasoningRecord[];
  actions: ActionRecord[];
  artifacts: Artifact[];
};

export type ServerEvent =
  | ({ type: "session.snapshot" } & Snapshot)
  | {
      type: "session.state";
      status: string;
      engines: Engines;
      settings: SessionSettings;
    }
  | { type: "session.settings"; settings: SessionSettings; engines: Engines }
  | { type: "presence"; clients: number }
  | { type: "audio.level"; rms: number; speaking: boolean }
  | { type: "utterance.final"; utterance: Utterance }
  | { type: "reasoning.start"; id: string; trigger: string | null; engine: string; model: string }
  | { type: "reasoning.delta"; id: string; text: string }
  | {
      type: "reasoning.final";
      reasoning: ReasoningRecord;
      pending_actions: number;
    }
  | { type: "reasoning.failed"; id: string; message: string }
  | { type: "action.proposed"; action: ActionRecord }
  | { type: "action.executed"; action: ActionRecord; artifact: Artifact | null }
  | {
      type: "asr.status" | "llm.status";
      engine: string;
      model: string;
      degraded?: boolean;
      reason?: string;
    }
  | { type: "warning" | "error"; message: string }
  | { type: "pong"; ts: number };
