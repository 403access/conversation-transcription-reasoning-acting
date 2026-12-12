import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Language = "en" | "de";

const en = {
  "brand.tagline": "local voice loop",
  "nav.sessions": "Sessions",
  "nav.flow": "Flow",
  "nav.runtime": "Runtime",
  "nav.docs": "Docs",
  "nav.github": "GitHub",
  "sidebar.note": "Everything runs on this machine.",
  "sidebar.flow": "audio → whisper → ollama → actions",
  "sidebar.version": "v0.1.0 · MIT · local-first",
  "lang.switch": "Interface language",
  "lang.en": "English",
  "lang.de": "Deutsch",

  "common.connected": "connected",
  "common.connecting": "connecting",
  "common.offline": "offline",
  "common.mock": "mock",
  "common.listening": "listening",
  "common.idle": "idle",
  "common.speech": "speech",
  "common.micOff": "mic off",
  "common.apply": "Apply",
  "common.reset": "Reset",
  "common.close": "Close",
  "common.delete": "Delete",
  "common.open": "Open",
  "common.export": "Export",
  "common.settings": "Settings",
  "common.reasonNow": "Reason now",
  "common.startListening": "Start listening",
  "common.stopListening": "Stop listening",
  "common.starting": "Starting…",
  "common.auto": "Auto-detect",
  "common.stt": "STT",
  "common.llm": "LLM",

  "sessions.eyebrow": "Local session board",
  "sessions.title": "Sessions",
  "sessions.lede": "Each session is a microphone stream, its transcript, local reasoning traces and the actions they produced.",
  "sessions.new": "New session",
  "sessions.creating": "Creating…",
  "sessions.coreDown.title": "Core service unreachable",
  "sessions.coreDown.body": "{error}. Start it with make dev-core, then reload this page.",
  "sessions.engineNote": "Audio, transcripts and reasoning stay on this machine.",
  "sessions.runtimeLink": "Runtime details",
  "sessions.empty.title": "No sessions yet",
  "sessions.empty.body": "Start one, allow the microphone, and CTRA will segment speech, transcribe it with a local Whisper model, reason over the transcript and execute the actions it proposes.",
  "sessions.empty.cta": "Start the first session",
  "sessions.empty.note": "No cloud keys, no uploads. The mock engines make this work offline too.",
  "sessions.stats.utterances": "utterances",
  "sessions.stats.reasoning": "reasoning",
  "sessions.stats.actions": "actions",
  "sessions.deleteConfirm": "Delete “{title}”? This removes its transcript and artifacts.",
  "sessions.deleteAria": "Delete {title}",

  "session.defaultTitle": "Session · {date}",
  "session.allSessions": "All sessions",
  "session.clients": "{count} client(s)",
  "session.connectingTitle": "Connecting to the core service…",
  "session.connectingBody": "The dashboard is trying to open a session socket. If this persists, verify that the FastAPI service is running on port 8787.",
  "session.back": "Back to sessions",
  "session.mock.title": "Mock engines active",
  "session.mock.body": "The pipeline, event stream and action executor are real; transcription and reasoning are deterministic placeholders.",
  "session.micUnavailable.title": "Microphone unavailable",
  "session.micUnavailable.permission": "{message}. Check the browser microphone permission for this site.",
  "session.micUnavailable.open": "Could not open the microphone.",
  "session.pipelineNotice": "Pipeline notice",

  "transcript.title": "Live transcript",
  "transcript.subtitle": "{count} utterances this session",
  "transcript.empty.title": "Nothing transcribed yet",
  "transcript.empty.bodyOpen": "Press “Start listening”, allow the microphone, and speak. Audio is segmented on the server and transcribed locally.",
  "transcript.empty.bodyClosed": "Waiting for the core service. Start it with make dev-core and this panel will reconnect.",
  "transcript.audio": "{seconds}s audio",
  "transcript.asr": "asr {ms}ms",
  "transcript.filteredSubtitle": "{count} of {total} utterances in view",
  "transcript.rangeEmpty.title": "No utterances in this range",
  "transcript.rangeEmpty.body": "Widen the time range or reset it to see the full transcript.",

  "range.title": "Time range",
  "range.subtitle": "Trim the session timeline to focus on one moment. The transcript follows the selection.",
  "range.group": "Session time range",
  "range.startHandle": "Range start",
  "range.endHandle": "Range end",
  "range.in": "T0",
  "range.span": "ΔT",
  "range.countAll": "{count} utterances",
  "range.count": "{count} in range",
  "range.reset": "Full session",
  "range.hint": "Drag a border to trim · drag the window to shift · double-click to reset",
  "range.emptyTimeline": "timeline fills as you speak",

  "reasoning.title": "Reasoning",
  "reasoning.subtitle": "Local model reflections on the recent context",
  "reasoning.empty.title": "No reasoning yet",
  "reasoning.empty.body": "Once an utterance lands, CTRA debounces the stream and asks the local model what matters. You can also press “Reason now”.",
  "reasoning.streaming": "streaming…",
  "reasoning.latency": "{ms}ms",
  "reasoning.actions": "{count} actions",

  "actions.title": "Actions & artifacts",
  "actions.subtitle": "Executed locally in the session store",
  "actions.heading": "Actions",
  "artifacts.heading": "Artifacts",
  "actions.empty": "No actions proposed yet.",
  "artifacts.empty": "Notes and tasks created by actions appear here.",
  "action.status.executed": "executed",
  "action.status.rejected": "rejected",
  "action.status.proposed": "proposed",
  "action.status.todo": "todo",
  "action.status.doing": "doing",
  "action.status.done": "done",

  "settings.title": "Session settings",
  "settings.subtitle": "Applied to this session immediately",
  "settings.reasoningModel": "Reasoning model",
  "settings.modelHint": "Any model pulled into Ollama works. Mock mode is active when Ollama is offline.",
  "settings.asrModel": "ASR model",
  "settings.language": "Language",
  "settings.debounce": "Debounce (ms)",
  "settings.context": "Context utterances",
  "settings.autoReason": "Reason automatically after each utterance",
  "settings.systemPrompt": "System prompt",
  "settings.englishOnly": "This Whisper model is English-only. Choose “base” or “small” for German.",

  "runtime.eyebrow": "Runtime",
  "runtime.title": "Local engines",
  "runtime.lede": "CTRA never needs a hosted API. It talks to faster-whisper and Ollama over localhost and degrades to deterministic mock engines when either is missing.",
  "runtime.stt.title": "Speech-to-text",
  "runtime.stt.subtitle": "faster-whisper · CTranslate2",
  "runtime.llm.title": "Reasoning",
  "runtime.llm.subtitle": "Ollama chat completions",
  "runtime.activeEngine": "Active engine",
  "runtime.model": "Model",
  "runtime.suggested": "Suggested sizes",
  "runtime.installed": "Installed models",
  "runtime.none": "none detected",
  "runtime.sttHint": "Install the real engine with make models. Models download once and stay in the local Hugging Face cache.",
  "runtime.llmHint": "Suggested: {models}. Pull one with ollama pull llama3.2:3b.",
  "runtime.engineNotes": "Engine notes",
  "runtime.config.title": "Configuration",
  "runtime.config.subtitle": "Environment variables read at startup",
  "runtime.docs": "Docs",
  "table.variable": "Variable",
  "table.default": "Default",
  "table.purpose": "Purpose",

  "env.dataDir": "SQLite location for sessions and artifacts",
  "env.asrEngine": "auto · faster-whisper · mock",
  "env.asrModel": "Whisper model size (downloaded on first use); base is multilingual",
  "env.asrLanguage": "Transcription language; auto detects German and others",
  "env.llmEngine": "auto · ollama · mock",
  "env.llmModel": "Default Ollama model per session",
  "env.numCtx": "Ollama KV-cache window; 4096 keeps a 3B model near 2.6 GB",
  "env.ollamaUrl": "Local Ollama endpoint",
  "env.autoReason": "Reason automatically after each utterance",
  "env.debounce": "Quiet window before an automatic reasoning pass",
  "env.vad": "RMS energy threshold for speech",

  "notFound.title": "Not found",
  "notFound.body": "The page you asked for does not exist.",
  "notFound.back": "Back to sessions",
};

export type TranslationKey = keyof typeof en;

const de: Record<TranslationKey, string> = {
  "brand.tagline": "lokale Sprachschleife",
  "nav.sessions": "Sitzungen",
  "nav.flow": "Ablauf",
  "nav.runtime": "Laufzeit",
  "nav.docs": "Doku",
  "nav.github": "GitHub",
  "sidebar.note": "Alles läuft auf diesem Rechner.",
  "sidebar.flow": "Audio → Whisper → Ollama → Aktionen",
  "sidebar.version": "v0.1.0 · MIT · lokal",
  "lang.switch": "Sprache der Oberfläche",
  "lang.en": "English",
  "lang.de": "Deutsch",

  "common.connected": "verbunden",
  "common.connecting": "verbinde",
  "common.offline": "offline",
  "common.mock": "Mock",
  "common.listening": "hört zu",
  "common.idle": "bereit",
  "common.speech": "Sprache",
  "common.micOff": "Mikro aus",
  "common.apply": "Übernehmen",
  "common.reset": "Zurücksetzen",
  "common.close": "Schließen",
  "common.delete": "Löschen",
  "common.open": "Öffnen",
  "common.export": "Exportieren",
  "common.settings": "Einstellungen",
  "common.reasonNow": "Jetzt analysieren",
  "common.startListening": "Zuhören starten",
  "common.stopListening": "Zuhören stoppen",
  "common.starting": "Startet…",
  "common.auto": "Automatisch",
  "common.stt": "STT",
  "common.llm": "LLM",

  "sessions.eyebrow": "Lokales Sitzungsboard",
  "sessions.title": "Sitzungen",
  "sessions.lede": "Jede Sitzung ist ein Mikrofonstream, ihr Transkript, die lokalen Analyse-Spuren und die daraus entstandenen Aktionen.",
  "sessions.new": "Neue Sitzung",
  "sessions.creating": "Wird erstellt…",
  "sessions.coreDown.title": "Core-Dienst nicht erreichbar",
  "sessions.coreDown.body": "{error}. Starte ihn mit make dev-core und lade diese Seite neu.",
  "sessions.engineNote": "Audio, Transkripte und Analysen bleiben auf diesem Rechner.",
  "sessions.runtimeLink": "Laufzeitdetails",
  "sessions.empty.title": "Noch keine Sitzungen",
  "sessions.empty.body": "Starte eine Sitzung, erlaube das Mikrofon und CTRA segmentiert Sprache, transkribiert sie mit einem lokalen Whisper-Modell, analysiert das Transkript und führt vorgeschlagene Aktionen aus.",
  "sessions.empty.cta": "Erste Sitzung starten",
  "sessions.empty.note": "Keine Cloud-Keys, keine Uploads. Die Mock-Engines machen das auch offline lauffähig.",
  "sessions.stats.utterances": "Äußerungen",
  "sessions.stats.reasoning": "Analysen",
  "sessions.stats.actions": "Aktionen",
  "sessions.deleteConfirm": "„{title}“ löschen? Transkript und Artefakte werden mit entfernt.",
  "sessions.deleteAria": "{title} löschen",

  "session.defaultTitle": "Sitzung · {date}",
  "session.allSessions": "Alle Sitzungen",
  "session.clients": "{count} verbunden",
  "session.connectingTitle": "Verbinde mit dem Core-Dienst…",
  "session.connectingBody": "Das Dashboard öffnet einen Sitzungs-Socket. Falls das bleibt, prüfe, ob der FastAPI-Dienst auf Port 8787 läuft.",
  "session.back": "Zurück zu den Sitzungen",
  "session.mock.title": "Mock-Engines aktiv",
  "session.mock.body": "Pipeline, Event-Stream und Action-Ausführung sind echt; Transkription und Reasoning sind deterministische Platzhalter.",
  "session.micUnavailable.title": "Mikrofon nicht verfügbar",
  "session.micUnavailable.permission": "{message}. Prüfe die Mikrofonberechtigung des Browsers für diese Seite.",
  "session.micUnavailable.open": "Das Mikrofon konnte nicht geöffnet werden.",
  "session.pipelineNotice": "Hinweis zur Pipeline",

  "transcript.title": "Live-Transkript",
  "transcript.subtitle": "{count} Äußerungen in dieser Sitzung",
  "transcript.empty.title": "Noch nichts transkribiert",
  "transcript.empty.bodyOpen": "Drücke „Zuhören starten“, erlaube das Mikrofon und sprich. Audio wird auf dem Server segmentiert und lokal transkribiert.",
  "transcript.empty.bodyClosed": "Warte auf den Core-Dienst. Starte ihn mit make dev-core; dieses Panel verbindet sich automatisch.",
  "transcript.audio": "{seconds}s Audio",
  "transcript.asr": "ASR {ms} ms",
  "transcript.filteredSubtitle": "{count} von {total} Äußerungen im Blick",
  "transcript.rangeEmpty.title": "Keine Äußerungen in diesem Bereich",
  "transcript.rangeEmpty.body": "Erweitere den Zeitbereich oder setze ihn zurück, um das ganze Transkript zu sehen.",

  "range.title": "Zeitbereich",
  "range.subtitle": "Schneide die Sitzungs-Timeline auf einen Moment zu. Das Transkript folgt der Auswahl.",
  "range.group": "Zeitbereich der Sitzung",
  "range.startHandle": "Bereichsstart",
  "range.endHandle": "Bereichsende",
  "range.in": "T0",
  "range.span": "ΔT",
  "range.countAll": "{count} Äußerungen",
  "range.count": "{count} im Bereich",
  "range.reset": "Ganze Sitzung",
  "range.hint": "Grenze ziehen zum Kürzen · Fenster ziehen zum Verschieben · Doppelklick zum Zurücksetzen",
  "range.emptyTimeline": "Timeline füllt sich beim Sprechen",

  "reasoning.title": "Analyse",
  "reasoning.subtitle": "Gedanken des lokalen Modells zum aktuellen Kontext",
  "reasoning.empty.title": "Noch keine Analyse",
  "reasoning.empty.body": "Sobald eine Äußerung eintrifft, wartet CTRA kurz und fragt das lokale Modell, was jetzt wichtig ist. Du kannst auch „Jetzt analysieren“ drücken.",
  "reasoning.streaming": "streamt…",
  "reasoning.latency": "{ms} ms",
  "reasoning.actions": "{count} Aktionen",

  "actions.title": "Aktionen & Artefakte",
  "actions.subtitle": "Lokal im Sitzungsspeicher ausgeführt",
  "actions.heading": "Aktionen",
  "artifacts.heading": "Artefakte",
  "actions.empty": "Noch keine Aktionen vorgeschlagen.",
  "artifacts.empty": "Notizen und Aufgaben aus Aktionen erscheinen hier.",
  "action.status.executed": "ausgeführt",
  "action.status.rejected": "abgelehnt",
  "action.status.proposed": "vorgeschlagen",
  "action.status.todo": "offen",
  "action.status.doing": "in Arbeit",
  "action.status.done": "erledigt",

  "settings.title": "Sitzungseinstellungen",
  "settings.subtitle": "Wird sofort auf diese Sitzung angewendet",
  "settings.reasoningModel": "Reasoning-Modell",
  "settings.modelHint": "Jedes in Ollama geladene Modell funktioniert. Ohne Ollama ist der Mock-Modus aktiv.",
  "settings.asrModel": "ASR-Modell",
  "settings.language": "Sprache",
  "settings.debounce": "Wartezeit (ms)",
  "settings.context": "Kontext-Äußerungen",
  "settings.autoReason": "Nach jeder Äußerung automatisch analysieren",
  "settings.systemPrompt": "System-Prompt",
  "settings.englishOnly": "Dieses Whisper-Modell kann nur Englisch. Wähle „base“ oder „small“ für Deutsch.",

  "runtime.eyebrow": "Laufzeit",
  "runtime.title": "Lokale Engines",
  "runtime.lede": "CTRA braucht keine gehostete API. Es spricht faster-whisper und Ollama über localhost an und fällt auf deterministische Mock-Engines zurück, wenn etwas fehlt.",
  "runtime.stt.title": "Spracherkennung",
  "runtime.stt.subtitle": "faster-whisper · CTranslate2",
  "runtime.llm.title": "Reasoning",
  "runtime.llm.subtitle": "Ollama Chat-Completions",
  "runtime.activeEngine": "Aktive Engine",
  "runtime.model": "Modell",
  "runtime.suggested": "Empfohlene Größen",
  "runtime.installed": "Installierte Modelle",
  "runtime.none": "keine erkannt",
  "runtime.sttHint": "Installiere die echte Engine mit make models. Modelle werden einmal geladen und bleiben im lokalen Hugging-Face-Cache.",
  "runtime.llmHint": "Empfohlen: {models}. Lade eins mit ollama pull llama3.2:3b.",
  "runtime.engineNotes": "Engine-Hinweise",
  "runtime.config.title": "Konfiguration",
  "runtime.config.subtitle": "Umgebungsvariablen, die beim Start gelesen werden",
  "runtime.docs": "Doku",
  "table.variable": "Variable",
  "table.default": "Standard",
  "table.purpose": "Zweck",

  "env.dataDir": "Ablageort der SQLite-Datei für Sitzungen und Artefakte",
  "env.asrEngine": "auto · faster-whisper · mock",
  "env.asrModel": "Whisper-Modellgröße (Download beim ersten Einsatz); base ist mehrsprachig",
  "env.asrLanguage": "Transkriptionssprache; auto erkennt Deutsch und andere Sprachen",
  "env.llmEngine": "auto · ollama · mock",
  "env.llmModel": "Standard-Ollama-Modell pro Sitzung",
  "env.numCtx": "Ollama-KV-Cache-Fenster; 4096 hält ein 3B-Modell bei etwa 2,6 GB",
  "env.ollamaUrl": "Lokaler Ollama-Endpunkt",
  "env.autoReason": "Nach jeder Äußerung automatisch analysieren",
  "env.debounce": "Ruhefenster vor einer automatischen Analyse",
  "env.vad": "RMS-Energie-Schwelle für Sprache",

  "notFound.title": "Nicht gefunden",
  "notFound.body": "Diese Seite existiert nicht.",
  "notFound.back": "Zurück zu den Sitzungen",
};

type Variables = Record<string, string | number>;

export type I18n = {
  lang: Language;
  setLang: (language: Language) => void;
  t: (key: TranslationKey, variables?: Variables) => string;
  locale: string;
};

const I18nContext = createContext<I18n | null>(null);

function initialLanguage(): Language {
  try {
    const saved = window.localStorage.getItem("ctra.lang");
    if (saved === "de" || saved === "en") return saved;
    return navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
  } catch {
    return "en";
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem("ctra.lang", lang);
    } catch {
      /* storage may be unavailable */
    }
  }, [lang]);

  const setLang = useCallback((language: Language) => setLangState(language), []);

  const t = useCallback(
    (key: TranslationKey, variables?: Variables) => {
      const template = (lang === "de" ? de : en)[key];
      if (!variables) return template;
      return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
        variables[name] !== undefined ? String(variables[name]) : `{${name}}`,
      );
    },
    [lang],
  );

  const value = useMemo<I18n>(
    () => ({ lang, setLang, t, locale: lang === "de" ? "de-DE" : "en-GB" }),
    [lang, setLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
