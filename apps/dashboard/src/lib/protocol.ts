export type EngineInfo = {
  engine: string;
  model: string;
  local: boolean;
  mock: boolean;
  available?: string[];
};

export type VoiceInfo = {
  name: string;
  language: string | null;
};

export type TtsEngineInfo = EngineInfo & {
  voices: VoiceInfo[];
};

export type Engines = {
  asr: EngineInfo;
  llm: EngineInfo;
  tts: TtsEngineInfo;
  notes: string[];
  ollama_models?: string[];
};

export type AsrCatalogEntry = {
  id: string;
  engine: string;
  label: string;
  license: string;
  languages: string;
  multilingual: boolean;
  description: string;
  tags: string[];
  installed: boolean;
  disk_bytes: number;
  ram_bytes: number;
  cpu_cores: number;
};

export type LlmCatalogEntry = {
  id: string;
  family: string;
  params_b: number;
  disk_bytes: number;
  weights_bytes: number;
  kv_bytes_per_1k: number;
  cpu_cores: number;
  context_k: number;
  license: string;
  german: boolean;
  german_note: string;
  capabilities: string[];
  description: string;
  tier: string;
  recommended: boolean;
  legacy: boolean;
  installed: boolean;
};

export type SupportingModel = {
  id: string;
  category: string;
  category_title: string;
  name: string;
  provider: string;
  license: string;
  german: boolean;
  german_note: string;
  description: string;
  recommended: boolean;
  tag: string | null;
  installable: boolean;
  installed: boolean;
  size: string;
  context: string;
};

export type ModelsResponse = Engines & {
  asr_models: string[];
  asr_eval_models?: string[];
  asr_installed?: string[];
  asr_catalog?: AsrCatalogEntry[];
  asr_model_options: Record<string, string[]>;
  asr_engines: string[];
  llm_suggestions: string[];
  llm_catalog?: LlmCatalogEntry[];
  llm_eval_models?: string[];
  supporting_models?: SupportingModel[];
  asr_languages: (string | null)[];
  tts_engines: string[];
};

export type SessionSettings = {
  profile: string;
  asr_engine: "auto" | "faster-whisper" | "sherpa-onnx" | "apple-speech" | "vosk" | "cohere-transcribe" | "mock";
  asr_model: string;
  asr_ensemble?: string[];
  asr_language: string | null;
  llm_engine: "auto" | "ollama" | "mock";
  llm_model: string;
  llm_think?: "off" | "low" | "medium" | "high";
  reasoning_enabled: boolean;
  auto_reason: boolean;
  reason_every: number;
  reason_debounce_ms: number;
  context_utterances: number;
  audio_chunk_ms: number;
  speak_replies: boolean;
  tts_voice: string | null;
  system_prompt: string;
};

export type PipelineMode = "realtime" | "digest" | "assist" | "capture";

export type ResourceComponent = {
  id: "runtime" | "asr" | "llm" | "tts";
  model?: string;
  ram_bytes: number;
  disk_bytes: number;
  download_bytes?: number;
  kv_bytes?: number;
  first_load_bytes?: number;
  session_ram_bytes?: number;
  sessions?: number;
  installed: boolean;
};

export type EstimateResource = {
  ok: boolean;
  verdict: "comfortable" | "tight" | "insufficient";
  warnings: string[];
  sessions: number;
  recording_hours: number;
  ram: {
    required: number;
    total: number | null;
    available: number | null;
    headroom: number | null;
    ratio_total: number | null;
    ratio_available: number | null;
    browser_bytes: number;
    os_reserve_bytes: number;
    machine_required: number;
    machine_headroom: number | null;
    machine_ratio: number | null;
    machine_fits: boolean;
  };
  disk: {
    models_total: number;
    download_required: number;
    recording_bytes: number;
    recording_hours: number;
    needed_now: number;
    free: number | null;
    headroom: number | null;
    ratio: number | null;
  };
  cpu: { required_cores: number; cores: number; ok: boolean };
  gpu: {
    name: string | null;
    backend: string;
    memory: number | null;
    unified: boolean;
  };
  num_ctx: number;
  components: ResourceComponent[];
};

export type SystemResources = {
  platform: string;
  machine: string;
  cpu: { name: string | null; count: number };
  memory: { total: number | null; available: number | null };
  disk: { path: string; total: number | null; free: number | null };
  gpu: { name: string | null; backend: string; memory: number | null; unified: boolean };
};

export type ModelFootprint = {
  id: string;
  engine?: string;
  disk_bytes: number;
  ram_bytes: number;
  cpu_cores: number;
};

export type LlmFootprint = {
  id: string;
  params_b: number;
  disk_bytes: number;
  weights_bytes: number;
  kv_bytes_per_1k: number;
  cpu_cores: number;
};

export type SystemResponse = {
  system: SystemResources;
  catalog: {
    asr_models: ModelFootprint[];
    llm_models: LlmFootprint[];
    asr_languages: (string | null)[];
    tts_engines: string[];
  };
  defaults: {
    asr_engine: string;
    asr_model: string;
    llm_engine: string;
    llm_model: string;
    num_ctx: number;
    tts_engine: string;
  };
  effective: {
    asr_engine: string;
    asr_available?: string[];
    llm_engine: string;
    ollama_models: string[];
  };
};

export type EstimateResponse = {
  system: SystemResources;
  estimate: EstimateResource;
};

export type ProfileCreatePayload = {
  id: string;
  name: string;
  tagline?: string;
  description?: string;
  pipeline: PipelineMode;
  asr_engine: "auto" | "faster-whisper" | "sherpa-onnx" | "apple-speech" | "vosk" | "cohere-transcribe" | "mock";
  asr_model: string;
  asr_language: string | null;
  llm_engine: "auto" | "ollama" | "mock";
  llm_model: string;
  llm_think?: "off" | "low" | "medium" | "high";
  reasoning_enabled: boolean;
  auto_reason: boolean;
  reason_every: number;
  reason_debounce_ms: number;
  context_utterances: number;
};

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
    llm_think?: string;
  };
  pipeline_config: {
    reasoning_enabled: boolean;
    auto_reason: boolean;
    reason_every: number;
    reason_debounce_ms: number;
    context_utterances: number;
    llm_think?: string;
  };
  available: boolean;
  missing: string[];
  custom: boolean;
  resources?: EstimateResource;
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

export type WordTiming = {
  text: string;
  start_ms: number;
  end_ms: number;
};

export type TranscriptCandidate = {
  model: string;
  text: string;
  weight: number;
  error?: string | null;
  latency_ms?: number | null;
};

export type Utterance = {
  id: string;
  session_id: string;
  text: string;
  start_ms: number;
  end_ms: number;
  language: string | null;
  speaker: string | null;
  words?: WordTiming[] | null;
  fusion?: string | null;
  candidates?: TranscriptCandidate[] | null;
  latency_ms: number;
  created_at: string;
};

export type TokenUsage = {
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  load_ms?: number | null;
  prompt_eval_ms?: number | null;
  eval_ms?: number | null;
  total_ms?: number | null;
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
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
  system_prompt?: string | null;
  input?: string | null;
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
  latency_ms?: number | null;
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
  audio?: AudioInfo;
};

export type AudioInfo = {
  available: boolean;
  url: string;
  size_bytes: number;
  duration_ms: number;
  sample_rate: number;
  channels: number;
  bits_per_sample: number;
  mime: string;
};

export type AudioPeaks = {
  available: boolean;
  buckets: number;
  duration_ms: number;
  sample_rate: number;
  peaks: number[];
};

export type BenchmarkSegment = {
  index: number;
  start_ms: number;
  end_ms: number;
  text: string;
  language: string | null;
  latency_ms: number;
};

export type BenchmarkModelResult = {
  requested_model: string;
  engine: string;
  model: string;
  segments: number;
  speech_ms: number;
  recording_ms: number;
  total_ms: number;
  elapsed_ms: number;
  avg_ms: number;
  p50_ms: number;
  p95_ms: number;
  min_ms: number;
  max_ms: number;
  realtime_factor: number | null;
  chars: number;
  words: number;
  language: string | null;
  languages: string[];
  transcript: string;
  segments_detail: BenchmarkSegment[];
  error: string | null;
  wer: number | null;
};

export type BenchmarkRecord = {
  id: string;
  session_id: string;
  models: string[];
  language: string | null;
  reference: string | null;
  recording_ms: number;
  segments: number;
  results: BenchmarkModelResult[];
  created_at: string;
};

export type EvalProfile = "clean" | "accented" | "noisy";

export type EvalContent = {
  kind?: string;
  year?: number;
  speakers?: number;
  speaker_notes?: string;
  accent?: string;
  mic?: string;
  environment?: string;
  music?: boolean;
  overlap?: "none" | "low" | "medium" | "high" | string;
  speech_to_floor_db?: number;
  topic?: string;
  caption_lang?: string;
};

export type EvalSource = {
  platform?: string;
  url?: string;
  title?: string;
  year?: number;
  license?: string;
  captions?: string;
  creator?: string;
  published?: string;
  transcript?: string;
  corpus?: string;
  meeting?: string;
  channel?: string;
};

export type EvalFixture = {
  id: string;
  profile: EvalProfile;
  language: string | null;
  duration_s: number | null;
  source: EvalSource;
  content?: EvalContent;
  notes: string;
  reference?: string;
  reference_words?: number;
  has_audio?: boolean;
  has_thumbnail?: boolean;
};

export type EvalRow = {
  fixture: string;
  profile: EvalProfile;
  model: string;
  engine: string;
  language: string | null;
  wer: number | null;
  p50_ms: number;
  p95_ms: number;
  realtime_factor: number | null;
  segments: number;
  words: number;
  reference_words: number;
  transcript: string;
  reference: string;
  error: string | null;
  latencies_ms?: number[];
};

export type EvalProgress = {
  done: number;
  total: number;
  duration_s?: number;
  total_duration_s?: number;
};

export type EvalModelSummary = {
  model: string;
  engine: string;
  fixtures: number;
  wer: number | null;
  p95_ms: number;
  mean_realtime_factor: number | null;
  failures: number;
};

export type AsrEvalResult = {
  generated_at: string;
  host: { platform?: string; machine?: string; cpus?: number; python?: string };
  fixtures: EvalFixture[];
  models: string[];
  rows: EvalRow[];
  summary: EvalModelSummary[];
};

export type EnsembleMetrics = {
  clips: number;
  reference_words: number;
  wer: number | null;
  rover: number | null;
  best_single: number | null;
  best_single_model: string | null;
  oracle: number | null;
  gain: number | null;
  primary_agreement_rate: number | null;
};

export type EnsembleBreakdownRow = {
  key: string;
  clips: number;
  wer: number | null;
  oracle: number | null;
};

export type EnsembleCandidateRow = {
  model: string;
  text: string;
  weight: number;
  wer: number | null;
  error: string | null;
  p95_ms: number | null;
  engine: string | null;
};

export type EnsembleClipRow = {
  fixture: string;
  profile: string | null;
  language: string | null;
  duration_s: number | null;
  reference: string;
  reference_words: number;
  transcript: string;
  wer: number | null;
  oracle: number | null;
  best_single_wer: number | null;
  best_single_model: string | null;
  primary_agreement: boolean;
  candidates: EnsembleCandidateRow[];
};

export type EnsembleSelection = {
  models: string[];
  primary: string;
  metrics: EnsembleMetrics;
  breakdown: {
    profile: EnsembleBreakdownRow[];
    language: EnsembleBreakdownRow[];
  };
  rows: EnsembleClipRow[];
};

export type EnsemblePool = {
  id: string;
  models: string[];
  primary: string;
  metrics: EnsembleMetrics;
};

export type EnsembleEvalResponse = {
  generated_at: string | null;
  available_models: string[];
  weights: Record<string, number>;
  presets?: EnsemblePool[];
  selection: EnsembleSelection;
};

export type AsrEvalStatus = {
  running: boolean;
  models?: string[];
  completed?: string[];
  current?: string | null;
  queued?: string[];
  progress?: Record<string, EvalProgress>;
  rows?: EvalRow[];
  updated_at?: string;
};

export type ReasoningExpectedAction = {
  type: string;
  keywords: string[];
};

export type ReasoningFixture = {
  id: string;
  title: string;
  language: string;
  transcript: string[];
  expected_actions: ReasoningExpectedAction[];
  forbidden_keywords: string[];
  mention_any: string[];
  max_words: number;
};

export type ReasoningMetrics = {
  prose: string;
  actions: { type: string; payload?: Record<string, unknown> }[];
  malformed_blocks: number;
  format_ok: boolean;
  matched_actions: number;
  expected_actions: number;
  action_precision: number;
  action_recall: number;
  action_f1: number;
  forbidden_hits: string[];
  grounded: boolean;
  language: string;
  language_ok: boolean;
  words: number;
  word_limit_ok: boolean;
  score: number;
};

export type ReasoningEvalRow = {
  fixture: string;
  title: string;
  language: string;
  model: string;
  transcript: string[];
  text: string;
  reference: string;
  actions: { type: string; payload?: Record<string, unknown> }[];
  expected_actions: ReasoningExpectedAction[];
  first_token_ms: number | null;
  latency_ms: number;
  metrics: ReasoningMetrics | null;
  error: string | null;
};

export type ReasoningModelSummary = {
  model: string;
  fixtures: number;
  failures: number;
  average_score: number | null;
  passed: number;
  action_precision: number | null;
  action_recall: number | null;
  action_f1: number | null;
  format_rate: number | null;
  grounded_rate: number | null;
  language_rate: number | null;
  word_limit_rate: number | null;
  mean_ttft_ms: number | null;
  p95_latency_ms: number;
};

export type ReasoningEvalResult = {
  generated_at: string;
  fixtures: ReasoningFixture[];
  models: string[];
  rows: ReasoningEvalRow[];
  summary: ReasoningModelSummary[];
};

export type ReasoningEvalEvent =
  | { type: "start"; models: string[]; fixtures: ReasoningFixture[] }
  | {
      type: "fixture";
      fixture: string;
      index: number;
      total: number;
      rows: ReasoningEvalRow[];
    }
  | { type: "done"; result: ReasoningEvalResult }
  | { type: "error"; detail: string };

export type EvalEvent =
  | { type: "start"; models: string[]; fixtures: EvalFixture[] }
  | {
      type: "fixture";
      fixture: string;
      index: number;
      total: number;
      rows: EvalRow[];
    }
  | { type: "done"; result: AsrEvalResult }
  | { type: "error"; detail: string };

export type BenchmarkEvent =
  | {
      type: "start";
      models: string[];
      segments: number;
      recording_ms: number;
      language: string | null;
      reference: boolean;
    }
  | {
      type: "model.start";
      model: string;
      engine: string;
      effective_model: string;
    }
  | ({ type: "progress"; model: string; segments: number } & BenchmarkSegment)
  | { type: "model.done"; result: BenchmarkModelResult }
  | { type: "done"; benchmark: BenchmarkRecord }
  | { type: "error"; detail: string };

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
  | { type: "audio.progress"; audio: AudioInfo }
  | {
      type: "utterance.final";
      utterance: Utterance;
      fusion?: string | null;
      candidates?: TranscriptCandidate[] | null;
    }
  | {
      type: "transcript.partial";
      text: string;
      language: string | null;
      start_ms: number;
      end_ms: number;
    }
  | {
      type: "reasoning.start";
      id: string;
      trigger: string | null;
      engine: string;
      model: string;
      system_prompt?: string | null;
      input?: string | null;
    }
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
      type: "speech.start";
      id: string;
      text: string;
      engine: string;
      model: string;
      voice: string | null;
      language: string | null;
      trigger: string | null;
      source: string;
      chars?: number;
      words?: number;
      chunk_count?: number;
    }
  | {
      type: "speech.chunk";
      id: string;
      index: number;
      chunk_count: number;
      text: string;
      engine: string;
      model: string;
      voice: string | null;
      language: string | null;
      mime: string;
      duration_ms: number;
      latency_ms?: number;
      audio: string;
      trigger: string | null;
      source: string;
    }
  | {
      type: "speech.final";
      id: string;
      index?: number;
      chunk_count?: number;
      text: string;
      engine: string;
      model: string;
      voice: string | null;
      language: string | null;
      mime: string;
      duration_ms: number;
      latency_ms?: number;
      realtime_factor?: number | null;
      chars?: number;
      words?: number;
      audio: string;
      trigger: string | null;
      source: string;
    }
  | { type: "speech.failed"; id: string; message: string }
  | { type: "speech.stopped"; id: string | null; reason: string }
  | {
      type: "asr.status" | "llm.status";
      engine: string;
      model: string;
      degraded?: boolean;
      reason?: string;
    }
  | {
      type: "tts.status";
      engine: string;
      model: string;
      voices: VoiceInfo[];
      degraded?: boolean;
      reason?: string;
    }
  | { type: "warning" | "error"; message: string }
  | { type: "pong"; ts: number };
