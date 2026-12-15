import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router-dom";
import { ActionsPanel } from "../components/ActionsPanel";
import { ConnectionDot, EngineBadge, StatusBadge } from "../components/Badges";
import { ConversationCanvas } from "../components/ConversationCanvas";
import { DetailTable } from "../components/DetailTable";
import { Dropdown, type DropdownOption } from "../components/Dropdown";
import { Icon } from "../components/Icon";
import { LayoutProfilesControl } from "../components/LayoutProfilesControl";
import { LiveAreaPreview } from "../components/LiveAreaPreview";
import {
  MultiDropdown,
  type MultiDropdownOption,
} from "../components/MultiDropdown";
import { ProcessingLog } from "../components/ProcessingLog";
import { ReasoningPanel } from "../components/ReasoningPanel";
import { RecordingPanel } from "../components/RecordingPanel";
import {
  ResizableGroup,
  type ResizablePaneItem,
} from "../components/ResizableGroup";
import { SettingsPanel } from "../components/SettingsPanel";
import { TimeRange, type TimeRangeValue } from "../components/TimeRange";
import { TranscriptPanel } from "../components/TranscriptPanel";
import { api } from "../lib/api";
import { MicStream } from "../lib/audio";
import { useI18n } from "../lib/i18n";
import {
  LIVE_AREA_IDS,
  getActiveLayoutProfileId,
  getLayoutProfiles,
  storeActiveLayoutProfileId,
  storeLayoutProfiles,
  type LayoutProfile,
  type LiveArea,
  type LiveLayout,
  type LiveStyle,
  type PaneSizesByGroup,
} from "../lib/preferences";
import { useSession } from "../lib/useSession";
import type { AudioPeaks } from "../lib/protocol";
import { useWordPlayback } from "../lib/useWordPlayback";

const MIN_RANGE_MS = 1000;

function normalizeRange(range: TimeRangeValue, total: number): TimeRangeValue {
  const start = Math.min(Math.max(0, range.start), Math.max(0, total - MIN_RANGE_MS));
  const duration = Math.min(Math.max(MIN_RANGE_MS, range.duration), total - start);
  return { start, duration };
}

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { t } = useI18n();
  const {
    state,
    sendAudio,
    reason,
    updateSettings,
    setLocalLevel,
    clearError,
    speak,
    stopSpeech,
  } = useSession(sessionId);
  const wordPlayback = useWordPlayback(sessionId);
  const micRef = useRef(new MicStream());
  const [micActive, setMicActive] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [tab, setTab] = useState<"live" | "recording" | "settings">("live");
  const [layoutProfiles, setLayoutProfiles] = useState<LayoutProfile[]>(() =>
    getLayoutProfiles(),
  );
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() => {
    const id = getActiveLayoutProfileId();
    return id && getLayoutProfiles().some((profile) => profile.id === id)
      ? id
      : null;
  });
  const initialProfile =
    layoutProfiles.find((profile) => profile.id === activeProfileId) ?? null;
  const [liveLayout, setLiveLayout] = useState<LiveLayout>(
    () => initialProfile?.layout ?? "default",
  );
  const [liveStyle, setLiveStyle] = useState<LiveStyle>(
    () => initialProfile?.style ?? "default",
  );
  const [liveMerged, setLiveMerged] = useState<boolean>(
    () => initialProfile?.merged ?? false,
  );
  const [visibleAreas, setVisibleAreas] = useState<LiveArea[]>(() =>
    initialProfile?.areas?.length ? initialProfile.areas : [...LIVE_AREA_IDS],
  );
  const [paneSizes, setPaneSizes] = useState<PaneSizesByGroup>(
    () => initialProfile?.paneSizes ?? {},
  );
  const [focus, setFocus] = useState<TimeRangeValue | null>(null);
  const [livePeaks, setLivePeaks] = useState<AudioPeaks | null>(null);
  const [livePeaksLoading, setLivePeaksLoading] = useState(false);
  const livePeaksRef = useRef<AudioPeaks | null>(null);
  const stackedRef = useRef<HTMLDivElement>(null);
  const [stackedHeight, setStackedHeight] = useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    return () => {
      void micRef.current.stop();
    };
  }, []);

  useEffect(() => {
    setFocus(null);
    setLivePeaks(null);
    setLivePeaksLoading(false);
    livePeaksRef.current = null;
    setDetailsOpen(false);
  }, [sessionId]);

  useEffect(() => {
    if (!detailsOpen) return;
    detailsCloseRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailsOpen]);

  const audioAvailable = state.audio?.available ?? false;
  const audioSize = state.audio?.size_bytes ?? 0;
  const utteranceCount = state.utterances.length;

  useEffect(() => {
    if (!sessionId || !audioAvailable) {
      livePeaksRef.current = null;
      setLivePeaks(null);
      setLivePeaksLoading(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setLivePeaksLoading((loading) => loading || livePeaksRef.current === null);
      api
        .audioPeaks(sessionId, 800, `${audioSize}-${utteranceCount}`)
        .then((data) => {
          if (!alive) return;
          livePeaksRef.current = data;
          setLivePeaks(data);
        })
        .catch(() => {
          if (!alive) return;
          livePeaksRef.current = null;
          setLivePeaks(null);
        })
        .finally(() => {
          if (alive) setLivePeaksLoading(false);
        });
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [sessionId, audioAvailable, audioSize, utteranceCount]);

  const audioChunkMs = state.session?.settings.audio_chunk_ms ?? 100;

  useEffect(() => {
    micRef.current.setChunkMs(audioChunkMs);
  }, [audioChunkMs]);

  useEffect(() => {
    if (state.connection === "closed" && micRef.current.active) {
      void micRef.current.stop();
      setMicActive(false);
    }
  }, [state.connection]);

  const toggleMic = async () => {
    if (micActive) {
      await micRef.current.stop();
      setMicActive(false);
      setLocalLevel(0);
      return;
    }
    setMicBusy(true);
    setMicError(null);
    try {
      await micRef.current.start(
        (pcm, level) => {
          sendAudio(pcm);
          setLocalLevel(level);
        },
        { chunkMs: audioChunkMs },
      );
      setMicActive(true);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? t("session.micUnavailable.permission", { message: err.message })
          : t("session.micUnavailable.open"),
      );
    } finally {
      setMicBusy(false);
    }
  };

  const speakReasoning = useCallback(
    (reasoningId: string, text: string) => speak({ reasoning_id: reasoningId, text }),
    [speak],
  );

  useLayoutEffect(() => {
    if (tab !== "live" || liveLayout !== "stacked") {
      setStackedHeight(null);
      return;
    }
    const measure = () => {
      const element = stackedRef.current;
      if (!element) return;
      const top = element.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(320, Math.round(window.innerHeight - top));
      setStackedHeight((current) =>
        current !== null && Math.abs(current - next) < 2 ? current : next,
      );
    };
    measure();
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [
    tab,
    liveLayout,
    micError,
    state.lastError,
    state.session?.settings.reasoning_enabled,
    state.engines?.asr.mock,
    state.engines?.llm.mock,
    state.engines?.tts?.mock,
  ]);

  const timelineEnd = useMemo(
    () =>
      state.utterances.reduce(
        (max, utterance) => Math.max(max, utterance.end_ms),
        0,
      ),
    [state.utterances],
  );
  const audioDuration = state.audio?.duration_ms ?? 0;
  const timelineTotal = useMemo(() => {
    const extent = Math.max(timelineEnd, audioDuration);
    return extent > 0 ? Math.max(extent, MIN_RANGE_MS) : 60_000;
  }, [timelineEnd, audioDuration]);
  const activeRange = useMemo(
    () =>
      focus
        ? normalizeRange(focus, timelineTotal)
        : { start: 0, duration: timelineTotal },
    [focus, timelineTotal],
  );
  const rangeEnd = activeRange.start + activeRange.duration;
  const visibleUtterances = useMemo(
    () =>
      focus
        ? state.utterances.filter(
            (utterance) =>
              utterance.end_ms > activeRange.start && utterance.start_ms < rangeEnd,
          )
        : state.utterances,
    [state.utterances, focus, activeRange.start, rangeEnd],
  );
  const rangeLabels = useMemo(
    () => ({
      group: t("range.group"),
      startHandle: t("range.startHandle"),
      endHandle: t("range.endHandle"),
      startValue: t("range.in"),
      spanValue: t("range.span"),
      empty: t("range.emptyTimeline"),
    }),
    [t],
  );
  const transcriptRange = useMemo(
    () => (focus ? { start: activeRange.start, end: rangeEnd } : null),
    [focus, activeRange.start, rangeEnd],
  );

  if (!sessionId) return null;

  if (!state.loaded && state.connection !== "open") {
    return (
      <div className="page">
        <div className="panel empty-board">
          <div className="empty-orbit" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <h2>{t("session.connectingTitle")}</h2>
          <p>{t("session.connectingBody")}</p>
          <Link className="button ghost" to="/sessions">
            <Icon name="back" /> {t("session.back")}
          </Link>
        </div>
      </div>
    );
  }

  const voiceOn = state.session?.settings.speak_replies ?? false;

  const toggleVoice = () => {
    if (!state.session) return;
    const next = !state.session.settings.speak_replies;
    if (!next) stopSpeech();
    updateSettings({ ...state.session.settings, speak_replies: next });
  };

  const mockEngines =
    (state.engines?.asr.mock ?? false) ||
    (state.engines?.llm.mock ?? false) ||
    (state.engines?.tts?.mock ?? false);
  const levelBars = 32;
  const meterLevel = Math.min(1, state.level * (micActive ? 6 : 1));
  const stackedLayout = liveLayout === "stacked";
  const meterBarHeights = Array.from({ length: levelBars }, (_, index) => {
    const baseline = 0.18 + 0.22 * Math.abs(Math.sin(index * 1.7));
    return Math.max(
      0.08,
      Math.min(1, baseline + meterLevel * (0.4 + (index % 5) / 8)),
    );
  });
  const areaSet = new Set<LiveArea>(visibleAreas);
  const showMeter = areaSet.has("meter");
  const showRange = areaSet.has("range");
  const showConversation = areaSet.has("conversation");
  const showTranscript = areaSet.has("transcript");
  const showReasoning = areaSet.has("reasoning");
  const showActions = areaSet.has("actions");
  const showProcessing = areaSet.has("processing");
  const showRightColumn = showReasoning || showActions;
  const showGrid = showTranscript || showRightColumn || showProcessing;
  const areaOptions: MultiDropdownOption[] = [
    {
      value: "meter",
      label: t("session.meter.title"),
      description: t("session.areas.meterDesc"),
      icon: "mic",
      preview: <LiveAreaPreview kind="meter" />,
    },
    {
      value: "range",
      label: t("range.title"),
      description: t("session.areas.rangeDesc"),
      icon: "range",
      preview: <LiveAreaPreview kind="range" />,
    },
    {
      value: "conversation",
      label: t("conversation.title"),
      description: t("session.areas.conversationDesc"),
      icon: "flow",
      preview: <LiveAreaPreview kind="conversation" />,
    },
    {
      value: "transcript",
      label: t("transcript.title"),
      description: t("session.areas.transcriptDesc"),
      icon: "note",
      preview: <LiveAreaPreview kind="transcript" />,
    },
    {
      value: "reasoning",
      label: t("reasoning.title"),
      description: t("session.areas.reasoningDesc"),
      icon: "sparkles",
      preview: <LiveAreaPreview kind="reasoning" />,
    },
    {
      value: "actions",
      label: t("actions.title"),
      description: t("session.areas.actionsDesc"),
      icon: "task",
      preview: <LiveAreaPreview kind="actions" />,
    },
    {
      value: "processing",
      label: t("processing.title"),
      description: t("session.areas.processingDesc"),
      icon: "gauge",
      preview: <LiveAreaPreview kind="processing" />,
    },
  ];
  const areaSummary =
    visibleAreas.length === LIVE_AREA_IDS.length
      ? t("session.areas.summaryAll")
      : t("session.areas.summaryCount", {
          selected: visibleAreas.length,
          total: LIVE_AREA_IDS.length,
        });
  const updateVisibleAreas = (values: string[]) => {
    setVisibleAreas(LIVE_AREA_IDS.filter((id) => values.includes(id)));
  };
  const showAllAreas = () => {
    setVisibleAreas([...LIVE_AREA_IDS]);
  };
  const selectLayoutProfile = (id: string) => {
    const profile = layoutProfiles.find((item) => item.id === id);
    if (!profile) return;
    setLiveLayout(profile.layout);
    setLiveStyle(profile.style);
    setLiveMerged(profile.merged);
    setVisibleAreas(
      profile.areas.length ? [...profile.areas] : [...LIVE_AREA_IDS],
    );
    setPaneSizes(profile.paneSizes ?? {});
    setActiveProfileId(profile.id);
    storeActiveLayoutProfileId(profile.id);
  };
  const resetLayoutView = () => {
    setLiveLayout("default");
    setLiveStyle("default");
    setLiveMerged(false);
    setVisibleAreas([...LIVE_AREA_IDS]);
    setPaneSizes({});
    setActiveProfileId(null);
    storeActiveLayoutProfileId(null);
  };
  const renameLayoutProfile = (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const current = layoutProfiles.find((profile) => profile.id === id);
    if (!current) return;
    if (
      layoutProfiles.some(
        (profile) =>
          profile.id !== id &&
          profile.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      return;
    }
    const next = layoutProfiles.map((profile) =>
      profile.id === id ? { ...profile, name: trimmed } : profile,
    );
    setLayoutProfiles(next);
    storeLayoutProfiles(next);
  };
  const deleteLayoutProfile = (id: string) => {
    const next = layoutProfiles.filter((profile) => profile.id !== id);
    setLayoutProfiles(next);
    storeLayoutProfiles(next);
    if (activeProfileId === id) {
      resetLayoutView();
    }
  };
  const overwriteLayoutProfile = (id: string) => {
    if (!layoutProfiles.some((profile) => profile.id === id)) return;
    const next = layoutProfiles.map((profile) =>
      profile.id === id
        ? {
            ...profile,
            layout: liveLayout,
            style: liveStyle,
            merged: liveMerged,
            areas: [...visibleAreas],
            paneSizes,
          }
        : profile,
    );
    setLayoutProfiles(next);
    storeLayoutProfiles(next);
    setActiveProfileId(id);
    storeActiveLayoutProfileId(id);
  };
  const saveLayoutProfile = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = layoutProfiles.find(
      (profile) => profile.name.toLowerCase() === trimmed.toLowerCase(),
    );
    const id =
      existing?.id ??
      `lp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const profile: LayoutProfile = {
      id,
      name: trimmed,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      layout: liveLayout,
      style: liveStyle,
      merged: liveMerged,
      areas: [...visibleAreas],
      paneSizes,
    };
    const next = existing
      ? layoutProfiles.map((item) => (item.id === id ? profile : item))
      : [...layoutProfiles, profile];
    setLayoutProfiles(next);
    storeLayoutProfiles(next);
    setActiveProfileId(id);
    storeActiveLayoutProfileId(id);
  };
  const bindPaneSizes = (
    key: string,
    orientation: "horizontal" | "vertical",
  ) => {
    const group = `${key}:${orientation}`;
    return {
      sizes: paneSizes[group] ?? {},
      onSizesChange: (next: Record<string, number>) =>
        setPaneSizes((current) => ({ ...current, [group]: next })),
    };
  };
  const meterPanel = (
  <section className="panel meter-panel">
    <header className="panel-head">
      <div>
        <h2>{t("session.meter.title")}</h2>
        <p>{t("session.meter.subtitle")}</p>
      </div>
    </header>
    <div className="panel-body meter-body">
      <div
        className="meter-canvas-wrap"
        role="meter"
        aria-label={t("session.meter.level")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(meterLevel * 100)}
      >
        <div className="level-meter-plot">
          <div className="level-meter-grid" aria-hidden="true">
            {[0, 25, 50, 75, 100].map((tick) => (
              <span
                key={tick}
                style={stackedLayout ? { left: `${tick}%` } : { bottom: `${tick}%` }}
              />
            ))}
          </div>
          <div
            className={`level-meter ${micActive ? "level-meter-live" : ""}`}
            aria-hidden="true"
          >
            {meterBarHeights.map((height, index) => (
              <span
                key={index}
                className="level-meter-bar"
                style={{
                  transform: stackedLayout
                    ? `scaleX(${height.toFixed(3)})`
                    : `scaleY(${height.toFixed(3)})`,
                }}
              />
            ))}
          </div>
        </div>
        <div className="level-meter-axis" aria-hidden="true">
          {[0, 25, 50, 75, 100].map((tick) => (
            <span
              key={tick}
              style={stackedLayout ? { left: `${tick}%` } : { bottom: `${tick}%` }}
            >
              <i />
              {tick}%
            </span>
          ))}
        </div>
      </div>
      <p className="meter-hint">
        <Icon name="mic" size={12} />
        <span>{t("session.meter.hint")}</span>
        <em>{Math.round(meterLevel * 100)}%</em>
      </p>
    </div>
  </section>
  );
  const liveLayoutOptions: DropdownOption[] = [
    {
      value: "default",
      label: t("session.layout.default"),
      description: t("session.layout.defaultDesc"),
      icon: "layers",
    },
    {
      value: "stacked",
      label: t("session.layout.stacked"),
      description: t("session.layout.stackedDesc"),
      icon: "range",
    },
  ];
  const liveStyleOptions: DropdownOption[] = [
    {
      value: "default",
      label: t("session.style.default"),
      description: t("session.style.defaultDesc"),
      icon: "layers",
    },
    {
      value: "flat",
      label: t("session.style.flat"),
      description: t("session.style.flatDesc"),
      icon: "range",
    },
  ];
  const timeRangeControl = (
    <TimeRange
      total={timelineTotal}
      value={activeRange}
      onChange={setFocus}
      orientation={stackedLayout ? "vertical" : "horizontal"}
      labels={rangeLabels}
      waveform={{
        peaks: livePeaks?.peaks ?? [],
        durationMs: livePeaks?.duration_ms ?? state.audio?.duration_ms ?? 0,
        currentMs: wordPlayback.playheadMs ?? 0,
        clipStartMs: wordPlayback.clipStartMs,
        clipEndMs: wordPlayback.clipEndMs,
        loading: livePeaksLoading,
        label: t("range.waveform.label"),
        loadingLabel: t("recording.waveform.loading"),
        emptyLabel: t("range.waveform.empty"),
        testId: "live-waveform",
      }}
    />
  );
  const rangePanel = (
    <section className="panel range-panel">
      <header className="panel-head">
        <div>
          <h2>{t("range.title")}</h2>
          <p>{t("range.subtitle")}</p>
        </div>
        <div className="range-actions">
          <span className={`range-count${focus ? " is-active" : ""}`}>
            {t(focus ? "range.count" : "range.countAll", {
              count: visibleUtterances.length,
            })}
          </span>
          <button
            type="button"
            className="button tiny ghost"
            onClick={() => setFocus(null)}
            disabled={!focus}
          >
            <Icon name="range" size={13} />
            {t("range.reset")}
          </button>
        </div>
      </header>
      <div className="panel-body range-body">
        {timeRangeControl}
        <p className="range-hint">
          <Icon name="range" size={12} />
          {t("range.hint")}
        </p>
      </div>
    </section>
  );
  const conversationPanel = (
    <ConversationCanvas
      utterances={state.utterances}
      total={timelineTotal}
      active={micActive}
      orientation={stackedLayout ? "vertical" : "horizontal"}
    />
  );
  const transcriptPanel = (
    <TranscriptPanel
      sessionId={sessionId}
      utterances={visibleUtterances}
      totalCount={state.utterances.length}
      range={transcriptRange}
      speaking={state.speaking}
      micActive={micActive}
      connection={state.connection}
      onPlayWord={wordPlayback.play}
      onPlayUtterance={wordPlayback.playUtterance}
      onStop={wordPlayback.stop}
      playingWord={wordPlayback.playing}
      playingUtteranceId={wordPlayback.playingUtteranceId}
      playheadMs={wordPlayback.playheadMs}
      playbackError={wordPlayback.error}
      partial={state.partial}
    />
  );
  const reasoningPanel = (
    <ReasoningPanel
      entries={state.reasoning}
      speech={state.speech}
      onSpeak={speakReasoning}
      onStop={stopSpeech}
      actions={state.actions}
    />
  );
  const actionsPanel = (
    <ActionsPanel
      actions={state.actions}
      artifacts={state.artifacts}
      reasoning={state.reasoning}
    />
  );
  const processingPanel = (
    <ProcessingLog
      activity={state.activity}
      utterances={state.utterances}
      reasoning={state.reasoning}
      actions={state.actions}
      artifacts={state.artifacts}
    />
  );
  const showMergedTimeline =
    liveMerged && (showMeter || showRange || showConversation);

  const mergedPanes: ResizablePaneItem[] = [];
  if (showMeter) {
    mergedPanes.push({
      id: "merged-meter",
      minSize: stackedLayout ? 28 : 72,
      style: stackedLayout ? { flex: "0.55 1 0%" } : { flex: "0 0 auto" },
      node: (
        <div className="merged-meter" aria-hidden="true">
          <div className="merged-meter-plot">
            <div className="level-meter-grid" aria-hidden="true">
              {[0, 25, 50, 75, 100].map((tick) => (
                <span
                  key={tick}
                  style={
                    stackedLayout
                      ? { left: `${tick}%` }
                      : { bottom: `${tick}%` }
                  }
                />
              ))}
            </div>
            <div
              className={`level-meter ${micActive ? "level-meter-live" : ""}`}
            >
              {meterBarHeights.map((height, index) => (
                <span
                  key={index}
                  className="level-meter-bar"
                  style={{
                    transform: stackedLayout
                      ? `scaleX(${height.toFixed(3)})`
                      : `scaleY(${height.toFixed(3)})`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      ),
    });
  }
  if (showConversation) {
    mergedPanes.push({
      id: "merged-conversation",
      minSize: stackedLayout ? 40 : 120,
      style: stackedLayout ? { flex: "1.15 1 0%" } : { flex: "0 0 auto" },
      node: (
        <div className="merged-conversation">
          <ConversationCanvas
            utterances={state.utterances}
            total={timelineTotal}
            active={micActive}
            orientation={stackedLayout ? "vertical" : "horizontal"}
            embedded
            exactTotal
            showTimeLabels={false}
          />
        </div>
      ),
    });
  }
  if (showRange) {
    mergedPanes.push({
      id: "merged-range",
      minSize: stackedLayout ? 60 : 150,
      style: stackedLayout ? { flex: "1.3 1 0%" } : { flex: "0 0 auto" },
      node: <div className="merged-range">{timeRangeControl}</div>,
    });
  }
  const mergedTimelinePanel = (
    <section className="panel merged-timeline-panel">
      <div
        className={`panel-body merged-timeline-body is-${
          stackedLayout ? "vertical" : "horizontal"
        }`}
      >
        <ResizableGroup
          className="merged-timeline-panes"
          orientation={stackedLayout ? "horizontal" : "vertical"}
          minSize={80}
          {...bindPaneSizes(
            "live-merged",
            stackedLayout ? "horizontal" : "vertical",
          )}
          panes={mergedPanes}
        />
      </div>
    </section>
  );

  const rightColumnPanes: ResizablePaneItem[] = [];
  if (showReasoning) {
    rightColumnPanes.push({ id: "reasoning", node: reasoningPanel, minSize: 90 });
  }
  if (showActions) {
    rightColumnPanes.push({ id: "actions", node: actionsPanel, minSize: 90 });
  }
  const rightColumn = (
    <ResizableGroup
      className="session-col"
      orientation="vertical"
      minSize={90}
      {...bindPaneSizes("live-right-column", "vertical")}
      panes={rightColumnPanes}
    />
  );

  const gridPanes: ResizablePaneItem[] = [];
  if (showTranscript) {
    gridPanes.push({
      id: "transcript",
      node: transcriptPanel,
      style: { flex: "1.12 1 0%" },
      minSize: 240,
    });
  }
  if (showRightColumn) {
    gridPanes.push({
      id: "right",
      node: rightColumn,
      style: { flex: "0.88 1 0%" },
      minSize: 240,
    });
  }
  if (showProcessing) {
    gridPanes.push({
      id: "processing",
      node: processingPanel,
      style: { flex: "1 1 0%" },
      minSize: 240,
    });
  }
  const gridPanel = showGrid ? (
    <ResizableGroup
      className={`session-grid${showTranscript && showRightColumn ? "" : " is-single"}`}
      orientation="horizontal"
      minSize={240}
      {...bindPaneSizes("live-grid", "horizontal")}
      panes={gridPanes}
    />
  ) : null;

  const rootPanes: ResizablePaneItem[] = [];
  if (liveMerged) {
    if (showMergedTimeline) {
      rootPanes.push({ id: "merged", node: mergedTimelinePanel, minSize: 180 });
    }
  } else {
    if (showMeter) rootPanes.push({ id: "meter", node: meterPanel, minSize: 120 });
    if (showRange) rootPanes.push({ id: "range", node: rangePanel, minSize: 140 });
    if (showConversation) {
      rootPanes.push({ id: "conversation", node: conversationPanel, minSize: 130 });
    }
  }
  if (gridPanel) rootPanes.push({ id: "grid", node: gridPanel, minSize: 180 });

  const stackedPanes: ResizablePaneItem[] = [];
  const stackedPaneStyle = { flex: "1 1 0%" };
  const stackedPaneMinSize = 120;
  if (liveMerged) {
    if (showMergedTimeline) {
      stackedPanes.push({
        id: "merged",
        node: mergedTimelinePanel,
        style: { flex: "1.8 1 0%" },
        minSize: 200,
      });
    }
  } else {
    if (showMeter) {
      stackedPanes.push({
        id: "meter",
        node: meterPanel,
        style: stackedPaneStyle,
        minSize: stackedPaneMinSize,
      });
    }
    if (showRange) {
      stackedPanes.push({
        id: "range",
        node: rangePanel,
        style: stackedPaneStyle,
        minSize: stackedPaneMinSize,
      });
    }
    if (showConversation) {
      stackedPanes.push({
        id: "conversation",
        node: conversationPanel,
        style: stackedPaneStyle,
        minSize: stackedPaneMinSize,
      });
    }
  }
  if (showTranscript) {
    stackedPanes.push({
      id: "transcript",
      node: transcriptPanel,
      style: stackedPaneStyle,
      minSize: stackedPaneMinSize,
    });
  }
  if (showReasoning) {
    stackedPanes.push({
      id: "reasoning",
      node: reasoningPanel,
      style: stackedPaneStyle,
      minSize: stackedPaneMinSize,
    });
  }
  if (showActions) {
    stackedPanes.push({
      id: "actions",
      node: actionsPanel,
      style: stackedPaneStyle,
      minSize: stackedPaneMinSize,
    });
  }
  if (showProcessing) {
    stackedPanes.push({
      id: "processing",
      node: processingPanel,
      style: stackedPaneStyle,
      minSize: stackedPaneMinSize,
    });
  }

  return (
    <div className="page session-page">
      <header className="session-head">
        <div className="session-title">
          <Link to="/sessions" className="back-link">
            <Icon name="back" size={14} /> {t("session.allSessions")}
          </Link>
          <h1>{state.session?.title ?? t("sessions.title")}</h1>
          <button
            type="button"
            className={`session-details-button${detailsOpen ? " is-open" : ""}`}
            aria-label={t("session.details.open")}
            aria-expanded={detailsOpen}
            aria-controls="session-details-sidebar"
            title={t("session.details.open")}
            data-testid="session-details-button"
            onClick={() => setDetailsOpen((open) => !open)}
          >
            <Icon name="info" size={17} />
          </button>
        </div>
        <div className="session-controls">
          <div className="session-controls-left">
          <div className="session-tabs" role="tablist" aria-label={t("session.tabs.label")}>
            <button
              type="button"
              role="tab"
              id="session-tab-live"
              className={`session-tab ${tab === "live" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "live"}
              aria-controls="session-panel-live"
              onClick={() => setTab("live")}
            >
              <Icon name="wave" size={15} />
              {t("session.tabs.live")}
            </button>
            <button
              type="button"
              role="tab"
              id="session-tab-recording"
              className={`session-tab ${tab === "recording" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "recording"}
              aria-controls="session-panel-recording"
              onClick={() => setTab("recording")}
            >
              <Icon name="wave" size={15} />
              {t("session.tabs.recording")}
            </button>
            <button
              type="button"
              role="tab"
              id="session-tab-settings"
              className={`session-tab ${tab === "settings" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "settings"}
              aria-controls="session-panel-settings"
              onClick={() => setTab("settings")}
            >
              <Icon name="settings" size={15} />
              {t("session.tabs.settings")}
            </button>
          </div>
          <div className="session-actions">
            <button
              type="button"
              className={`button ${micActive ? "danger" : "primary"}`}
              onClick={() => void toggleMic()}
              disabled={micBusy || state.connection !== "open"}
              aria-pressed={micActive}
            >
              <Icon name={micActive ? "stop" : "mic"} />
              {micBusy
                ? t("common.starting")
                : micActive
                  ? t("common.stopListening")
                  : t("common.startListening")}
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={() => reason()}
              disabled={
                !state.utterances.length ||
                state.connection !== "open" ||
                state.session?.settings.reasoning_enabled === false
              }
            >
              <Icon name="sparkles" />
              {t("common.reasonNow")}
            </button>
            <button
              type="button"
              className={`button ghost voice-toggle ${voiceOn ? "is-on" : ""}`.trim()}
              onClick={toggleVoice}
              disabled={!state.session || state.connection !== "open"}
              aria-pressed={voiceOn}
              title={voiceOn ? t("common.voiceOn") : t("common.voiceOff")}
              data-testid="voice-toggle"
            >
              <Icon name={voiceOn ? "volume" : "volumeOff"} />
              {voiceOn ? t("common.voiceOn") : t("common.voiceOff")}
            </button>
          </div>
          </div>
          <div className="session-controls-right">
              {tab === "live" ? (
                <div className="layout-profile-control">
                  <LayoutProfilesControl
                    profiles={layoutProfiles}
                    activeProfileId={activeProfileId}
                    onSelect={selectLayoutProfile}
                    onReset={resetLayoutView}
                    onCreate={saveLayoutProfile}
                    onRename={renameLayoutProfile}
                    onDelete={deleteLayoutProfile}
                    onOverwrite={overwriteLayoutProfile}
                  />
                </div>
              ) : null}
              {tab === "live" ? (
                <div className="live-layout-dropdown">
                  <Dropdown
                    label={t("session.layout.label")}
                    menuTitle={t("session.layout.menuTitle")}
                    prefix={t("session.layout.prefix")}
                    value={liveLayout}
                    options={liveLayoutOptions}
                    onChange={(value) => {
                      setLiveLayout(value === "stacked" ? "stacked" : "default");
                    }}
                    triggerIcon="layers"
                    align="end"
                  />
                </div>
              ) : null}
              {tab === "live" ? (
                <div className="live-areas-dropdown">
                  <MultiDropdown
                    label={t("session.areas.label")}
                    menuTitle={t("session.areas.menuTitle")}
                    prefix={t("session.areas.prefix")}
                    values={visibleAreas}
                    options={areaOptions}
                    onChange={updateVisibleAreas}
                    triggerIcon="filter"
                    summary={areaSummary}
                    showAllLabel={t("session.areas.showAll")}
                    onShowAll={showAllAreas}
                    minSelected={1}
                    align="end"
                  />
                </div>
              ) : null}
              {tab === "live" ? (
                <div className="live-style-dropdown">
                  <Dropdown
                    label={t("session.style.label")}
                    menuTitle={t("session.style.menuTitle")}
                    prefix={t("session.style.prefix")}
                    value={liveStyle}
                    options={liveStyleOptions}
                    onChange={(value) => {
                      setLiveStyle(value === "flat" ? "flat" : "default");
                    }}
                    triggerIcon="layers"
                    align="end"
                  />
                </div>
              ) : null}
              {tab === "live" ? (
                <button
                  type="button"
                  className={`button ghost merge-toggle${liveMerged ? " is-on" : ""}`}
                  aria-pressed={liveMerged}
                  title={t("session.merge.hint")}
                  data-testid="merge-timeline-toggle"
                  onClick={() => setLiveMerged((current) => !current)}
                >
                  <Icon name="flow" />
                  {t("session.merge.label")}
                </button>
              ) : null}
          </div>
        </div>
      </header>

      {micError ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("session.micUnavailable.title")}</strong>
            <span>{micError}</span>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setMicError(null)}
            aria-label={t("common.close")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {state.lastError ? (
        <div className="banner banner-warn">
          <Icon name="alert" />
          <div>
            <strong>{t("session.pipelineNotice")}</strong>
            <span>{state.lastError}</span>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={clearError}
            aria-label={t("common.close")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {state.session?.settings.reasoning_enabled === false ? (
        <div className="banner banner-info">
          <Icon name="alert" />
          <div>
            <strong>{t("session.reasoningOff.title")}</strong>
            <span>{t("session.reasoningOff.body")}</span>
          </div>
        </div>
      ) : null}

      {mockEngines ? (
        <div className="banner banner-info">
          <Icon name="wave" />
          <div>
            <strong>{t("session.mock.title")}</strong>
            <span>{t("session.mock.body")}</span>
          </div>
        </div>
      ) : null}

      {tab === "live" ? (
        <div
          className={`session-tabpanel live-tabpanel live-tab-layout-${liveLayout}${
            liveStyle === "flat" ? " live-style-flat" : ""
          }`}
          id="session-panel-live"
          role="tabpanel"
          aria-labelledby="session-tab-live"
        >
          {liveLayout === "stacked" ? (
            <ResizableGroup
              className="live-layout-stacked"
              orientation="horizontal"
              minSize={240}
              resizeLastPane
              {...bindPaneSizes("live-stacked", "horizontal")}
              panes={stackedPanes}
              rootRef={stackedRef}
              style={stackedHeight ? { height: `${stackedHeight}px` } : undefined}
              testId="live-layout-stacked"
            />
          ) : (
            <ResizableGroup
              className="live-layout-default"
              orientation="vertical"
              minSize={100}
              {...bindPaneSizes("live-default-root", "vertical")}
              panes={rootPanes}
            />
          )}
        </div>
      ) : tab === "recording" ? (
        <div
          className="session-tabpanel"
          id="session-panel-recording"
          role="tabpanel"
          aria-labelledby="session-tab-recording"
        >
          <RecordingPanel
            sessionId={sessionId}
            audio={state.audio}
            language={state.session?.settings.asr_language ?? null}
            currentModel={state.session?.settings.asr_model ?? "base"}
          />
        </div>
      ) : (
        <div
          className="session-tabpanel session-tabpanel-settings"
          id="session-panel-settings"
          role="tabpanel"
          aria-labelledby="session-tab-settings"
        >
          {state.session ? (
            <SettingsPanel
              settings={state.session.settings}
              engines={state.engines}
              onApply={updateSettings}
              onClose={() => setTab("live")}
            />
          ) : null}
        </div>
      )}
      {detailsOpen ? (
        <>
          <button
            type="button"
            className="session-details-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setDetailsOpen(false)}
          />
          <aside
            id="session-details-sidebar"
            className="session-details-sidebar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-details-title"
            data-testid="session-details-sidebar"
          >
            <header className="session-details-head">
              <div>
                <span className="eyebrow">{t("session.details.eyebrow")}</span>
                <h2 id="session-details-title">{t("session.details.title")}</h2>
              </div>
              <button
                ref={detailsCloseRef}
                type="button"
                className="icon-button"
                onClick={() => setDetailsOpen(false)}
                aria-label={t("session.details.close")}
                title={t("session.details.close")}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <div className="session-details-body">
              <DetailTable
                groups={[
                  {
                    label: t("session.details.group.connection"),
                    rows: [
                      {
                        label: t("session.details.status"),
                        value: <StatusBadge status={state.status} />,
                      },
                      {
                        label: t("session.details.connection"),
                        value: <ConnectionDot connection={state.connection} />,
                      },
                    ],
                  },
                  {
                    label: t("session.details.group.engines"),
                    rows: [
                      {
                        label: t("common.stt"),
                        value: (
                          <EngineBadge
                            label={t("common.stt")}
                            engine={state.engines?.asr}
                          />
                        ),
                      },
                      {
                        label: t("common.llm"),
                        value: (
                          <EngineBadge
                            label={t("common.llm")}
                            engine={state.engines?.llm}
                          />
                        ),
                      },
                      {
                        label: t("common.tts"),
                        value: (
                          <EngineBadge
                            label={t("common.tts")}
                            engine={state.engines?.tts}
                          />
                        ),
                      },
                    ],
                  },
                  {
                    label: t("session.details.group.session"),
                    rows: [
                      {
                        label: t("session.details.clients"),
                        value: t("session.clients", { count: state.clients }),
                      },
                      {
                        label: t("session.details.profile"),
                        value: state.session?.settings.profile ?? "custom",
                      },
                      {
                        label: t("session.details.sessionId"),
                        value: <code>{sessionId}</code>,
                      },
                    ],
                  },
                ]}
              />
              <div className="session-details-actions">
                <a
                  className="button ghost"
                  href={api.exportUrl(sessionId)}
                  download
                >
                  <Icon name="download" />
                  {t("common.export")}
                </a>
              </div>
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
