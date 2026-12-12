import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import {
  api,
  type ChatMessage,
  type ModelCapabilities,
  type SpeakPreviewResult,
  type TranscribePreviewResult,
} from "../lib/api";
import { MicStream } from "../lib/audio";
import { useI18n } from "../lib/i18n";

export type PreviewTarget =
  | { kind: "llm"; model: string }
  | { kind: "asr"; model: string; engine?: string }
  | { kind: "tts"; model: string; voice?: string | null; language?: string | null };

type Props = {
  target: PreviewTarget;
  asrModel: string;
  language?: string | null;
  onClose: () => void;
};

type ChatStats = {
  elapsedMs: number;
  firstTokenMs: number | null;
  totalTokens: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
};

type UiMessage = ChatMessage & { previews?: string[]; stats?: ChatStats };

function useRecorder() {
  const micRef = useRef<MicStream | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);

  const start = useCallback(async () => {
    if (micRef.current) return;
    chunksRef.current = [];
    const mic = new MicStream();
    await mic.start((pcm, peak) => {
      chunksRef.current.push(pcm);
      setLevel(peak);
    });
    micRef.current = mic;
    setRecording(true);
  }, []);

  const stop = useCallback(async (): Promise<Int16Array | null> => {
    const mic = micRef.current;
    if (!mic) return null;
    await mic.stop();
    micRef.current = null;
    setRecording(false);
    setLevel(0);
    const chunks = chunksRef.current;
    chunksRef.current = [];
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (!total) return null;
    const pcm = new Int16Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      pcm.set(chunk, offset);
      offset += chunk.length;
    }
    return pcm;
  }, []);

  useEffect(
    () => () => {
      void micRef.current?.stop();
      micRef.current = null;
    },
    [],
  );

  return { recording, level, start, stop };
}

function EngineBadge({ engine, model }: { engine: string; model: string }) {
  return (
    <span className="badge badge-muted preview-engine">
      {engine} · {model}
    </span>
  );
}

function ChatPreview({
  model,
  asrModel,
  language,
}: {
  model: string;
  asrModel: string;
  language?: string | null;
}) {
  const { t } = useI18n();
  const [capabilities, setCapabilities] = useState<ModelCapabilities | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [engine, setEngine] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRecorder();
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .modelCapabilities(model)
      .then((result) => {
        if (!cancelled) setCapabilities(result);
      })
      .catch(() => {
        if (!cancelled) setCapabilities(null);
      });
    return () => {
      cancelled = true;
    };
  }, [model]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const addImages = async (files: FileList | null) => {
    if (!files?.length) return;
    const urls: string[] = [];
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        if (file.size > 6_000_000) {
          setError(t("models.preview.imageTooLarge"));
          continue;
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        if (dataUrl.includes(",")) urls.push(dataUrl);
      }
      setImages((current) => [...current, ...urls].slice(0, 4));
    } catch {
      setError(t("models.preview.error"));
    }
  };

  const toggleRecording = async () => {
    setError(null);
    if (recorder.recording) {
      setTranscribing(true);
      try {
        const pcm = await recorder.stop();
        if (!pcm) {
          setError(t("models.preview.noAudio"));
          return;
        }
        const result = await api.transcribeSample(asrModel, pcm, language);
        setDraft((current) =>
          current ? `${current} ${result.text}` : result.text,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : t("models.preview.error"));
      } finally {
        setTranscribing(false);
      }
      return;
    }
    try {
      await recorder.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("models.preview.micDenied"));
    }
  };

  const send = async () => {
    const content = draft.trim();
    if ((!content && images.length === 0) || streaming) return;
    const userMessage: UiMessage = {
      role: "user",
      content,
      ...(images.length
        ? {
            images: images.map((url) => url.split(",", 2)[1] ?? ""),
            previews: images,
          }
        : {}),
    };
    const next = [...messages, userMessage].slice(-39);
    const payload: ChatMessage[] = next
      .filter((message) => message.content.trim() || message.images?.length)
      .map(({ role, content, images: messageImages }) => ({
        role,
        content,
        ...(messageImages?.length ? { images: messageImages } : {}),
      }));
    setMessages([...next, { role: "assistant", content: "" }]);
    setDraft("");
    setImages([]);
    setError(null);
    setEngine(null);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.chatModel(
        model,
        payload,
        (event) => {
          if (event.type === "start") {
            setEngine(`${event.engine} · ${event.model}`);
          } else if (event.type === "delta") {
            setMessages((current) => {
              const copy = [...current];
              const last = copy[copy.length - 1];
              if (!last || last.role !== "assistant") return current;
              copy[copy.length - 1] = { ...last, content: last.content + event.text };
              return copy;
            });
          } else if (event.type === "done") {
            setMessages((current) => {
              const copy = [...current];
              const last = copy[copy.length - 1];
              if (!last || last.role !== "assistant") return current;
              copy[copy.length - 1] = {
                ...last,
                stats: {
                  elapsedMs: event.elapsed_ms,
                  firstTokenMs: event.first_token_ms,
                  totalTokens: event.usage?.total_tokens ?? null,
                  promptTokens: event.usage?.prompt_tokens ?? null,
                  completionTokens: event.usage?.completion_tokens ?? null,
                },
              };
              return copy;
            });
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : t("models.preview.error"));
        setMessages((current) => {
          const last = current[current.length - 1];
          return last?.role === "assistant" && !last.content
            ? current.slice(0, -1)
            : current;
        });
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const canSend =
    (draft.trim().length > 0 || images.length > 0) &&
    !streaming &&
    !recorder.recording &&
    !transcribing;
  const vision = capabilities?.vision ?? false;

  return (
    <div className="preview-chat">
      <div className="preview-chat-log" ref={logRef}>
        {messages.length === 0 ? (
          <p className="preview-empty">{t("models.preview.llm.empty")}</p>
        ) : (
          messages.map((message, index) => (
            <div key={index} className={`preview-msg is-${message.role}`}>
              <span className="preview-role">
                {message.role === "user"
                  ? t("models.preview.you")
                  : t("models.preview.model")}
              </span>
              {message.previews?.length ? (
                <div className="preview-thumbs">
                  {message.previews.map((url, imageIndex) => (
                    <img key={imageIndex} src={url} alt="" />
                  ))}
                </div>
              ) : null}
              <p>
                {message.content ||
                  (streaming && index === messages.length - 1
                    ? t("models.preview.thinking")
                    : "")}
              </p>
              {message.stats ? (
                <span className="preview-stats">
                  <span>
                    {t("models.preview.elapsed", {
                      seconds: (message.stats.elapsedMs / 1000).toFixed(2),
                    })}
                  </span>
                  {message.stats.totalTokens != null ? (
                    <span
                      title={t("reasoning.tokenBreakdown", {
                        prompt: message.stats.promptTokens ?? 0,
                        completion: message.stats.completionTokens ?? 0,
                      })}
                    >
                      {t("models.preview.tokens", { count: message.stats.totalTokens })}
                    </span>
                  ) : null}
                  {message.stats.completionTokens != null && message.stats.elapsedMs > 0 ? (
                    <span>
                      {t("models.preview.tps", {
                        value: (
                          message.stats.completionTokens /
                          (message.stats.elapsedMs / 1000)
                        ).toFixed(1),
                      })}
                    </span>
                  ) : null}
                  {message.stats.firstTokenMs != null ? (
                    <span>
                      {t("models.preview.firstToken", { ms: message.stats.firstTokenMs })}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
          ))
        )}
      </div>

      {vision ? (
        <span className="badge badge-live preview-vision">
          {t("models.preview.vision")}
        </span>
      ) : null}
      {engine ? <span className="badge badge-muted preview-engine">{engine}</span> : null}
      {error ? <p className="preview-error">{error}</p> : null}

      {images.length ? (
        <div className="preview-thumbs is-compose">
          {images.map((url, index) => (
            <span key={index} className="preview-thumb">
              <img src={url} alt="" />
              <button
                type="button"
                aria-label={t("models.preview.removeImage")}
                onClick={() => setImages((current) => current.filter((_, i) => i !== index))}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="preview-compose">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder={t("models.preview.llm.placeholder")}
          rows={2}
          disabled={streaming}
        />
        <div className="preview-actions">
          {recorder.recording ? (
            <span className="preview-level">
              <span style={{ width: `${Math.min(100, Math.round(recorder.level * 140))}%` }} />
            </span>
          ) : null}
          <button
            type="button"
            className="button ghost tiny"
            onClick={() => void toggleRecording()}
            disabled={streaming || transcribing}
          >
            <Icon name={recorder.recording ? "stop" : "mic"} />
            {recorder.recording
              ? t("models.preview.stop")
              : transcribing
                ? t("models.preview.transcribing")
                : t("models.preview.voiceInput")}
          </button>
          {vision ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  void addImages(event.target.files);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                className="button ghost tiny"
                onClick={() => fileRef.current?.click()}
                disabled={streaming}
              >
                <Icon name="plus" />
                {t("models.preview.attach")}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="button primary tiny"
            onClick={() => void send()}
            disabled={!canSend}
          >
            {streaming ? t("models.preview.thinking") : t("models.preview.send")}
          </button>
        </div>
      </div>
    </div>
  );
}

function TranscribePreview({
  model,
  engine,
  language,
}: {
  model: string;
  engine?: string;
  language?: string | null;
}) {
  const { t } = useI18n();
  const recorder = useRecorder();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TranscribePreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setError(null);
    if (recorder.recording) {
      setBusy(true);
      try {
        const pcm = await recorder.stop();
        if (!pcm) {
          setError(t("models.preview.noAudio"));
          return;
        }
        setResult(await api.transcribeSample(model, pcm, language, undefined, engine));
      } catch (err) {
        setError(err instanceof Error ? err.message : t("models.preview.error"));
      } finally {
        setBusy(false);
      }
      return;
    }
    setResult(null);
    try {
      await recorder.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("models.preview.micDenied"));
    }
  };

  return (
    <div className="preview-recorder">
      <p className="preview-hint">{t("models.preview.asr.hint")}</p>
      {recorder.recording ? (
        <div className="preview-level is-large">
          <span style={{ width: `${Math.min(100, Math.round(recorder.level * 140))}%` }} />
        </div>
      ) : null}
      <div className="preview-actions">
        <button
          type="button"
          className={recorder.recording ? "button danger" : "button primary"}
          onClick={() => void toggle()}
          disabled={busy}
        >
          <Icon name={recorder.recording ? "stop" : "mic"} />
          {recorder.recording
            ? t("models.preview.stop")
            : busy
              ? t("models.preview.transcribing")
              : t("models.preview.record")}
        </button>
        {result ? <EngineBadge engine={result.engine} model={result.model} /> : null}
      </div>
      {error ? <p className="preview-error">{error}</p> : null}
      {result ? (
        <div className="preview-result">
          <span className="preview-role">{t("models.preview.transcript")}</span>
          <p>{result.text || t("models.preview.noSpeech")}</p>
          {result.language ? (
            <span className="muted small">{result.language.toUpperCase()}</span>
          ) : null}
          <span className="preview-stats">
            <span>
              {t("models.preview.audioLength", {
                seconds: (result.audio_ms / 1000).toFixed(1),
              })}
            </span>
            <span>{t("models.preview.asrLatency", { ms: result.latency_ms })}</span>
            {result.realtime_factor != null ? (
              <span>
                {t("models.preview.realtime", {
                  factor: result.realtime_factor.toFixed(1),
                })}
              </span>
            ) : null}
            <span>{t("models.preview.words", { count: result.words })}</span>
            <span>{t("models.preview.chars", { count: result.chars })}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function SpeakPreview({
  voice,
  language,
}: {
  voice?: string | null;
  language?: string | null;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SpeakPreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      audioRef.current = null;
    },
    [],
  );

  const play = (sample: SpeakPreviewResult) => {
    audioRef.current?.pause();
    const audio = new Audio(`data:${sample.mime};base64,${sample.audio}`);
    audioRef.current = audio;
    void audio.play().catch(() => undefined);
  };

  const speak = async () => {
    const clean = text.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const sample = await api.speakSample(clean, voice, language);
      setResult(sample);
      play(sample);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("models.preview.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="preview-speaker">
      <p className="preview-hint">{t("models.preview.tts.hint")}</p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={t("models.preview.tts.placeholder")}
        rows={3}
        maxLength={600}
      />
      <div className="preview-actions">
        <button
          type="button"
          className="button primary"
          onClick={() => void speak()}
          disabled={busy || !text.trim()}
        >
          <Icon name="volume" />
          {busy ? t("models.preview.speaking") : t("models.preview.speak")}
        </button>
        {result ? <EngineBadge engine={result.engine} model={result.model} /> : null}
        {result ? (
          <button
            type="button"
            className="button ghost tiny"
            onClick={() => play(result)}
          >
            <Icon name="play" />
            {t("models.preview.playAgain")}
          </button>
        ) : null}
      </div>
      {error ? <p className="preview-error">{error}</p> : null}
      {result ? (
        <p className="preview-stats">
          {result.voice ? <span>{result.voice}</span> : null}
          <span>
            {t("models.preview.audioLength", {
              seconds: (result.duration_ms / 1000).toFixed(1),
            })}
          </span>
          <span>{t("models.preview.ttsLatency", { ms: result.latency_ms })}</span>
          {result.realtime_factor != null ? (
            <span>
              {t("models.preview.realtime", {
                factor: result.realtime_factor.toFixed(1),
              })}
            </span>
          ) : null}
          <span>{t("models.preview.words", { count: result.words })}</span>
          <span>{t("models.preview.chars", { count: result.chars })}</span>
        </p>
      ) : null}
    </div>
  );
}

export function ModelPreview({ target, asrModel, language, onClose }: Props) {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const title =
    target.kind === "llm"
      ? t("models.preview.llm.title", { model: target.model })
      : target.kind === "asr"
        ? t("models.preview.asr.title", { model: target.model })
        : t("models.preview.tts.title", { voice: target.voice ?? target.model });

  return (
    <div className="preview-backdrop" onClick={onClose}>
      <div
        className="preview-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t("models.preview.dialog")}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="preview-head">
          <div>
            <span className="eyebrow">{t("models.preview.dialog")}</span>
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className="button ghost tiny"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="preview-body">
          {target.kind === "llm" ? (
            <ChatPreview model={target.model} asrModel={asrModel} language={language} />
          ) : target.kind === "asr" ? (
            <TranscribePreview
              model={target.model}
              engine={target.engine}
              language={language}
            />
          ) : (
            <SpeakPreview voice={target.voice} language={target.language} />
          )}
        </div>
      </div>
    </div>
  );
}
