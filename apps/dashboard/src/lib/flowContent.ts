export type Language = "en" | "de";

export type Localized = Record<Language, string>;

export type StageId =
  | "open"
  | "capture"
  | "segment"
  | "transcribe"
  | "reason"
  | "parse"
  | "act"
  | "speak"
  | "review";

export type GlyphName =
  | "open"
  | "capture"
  | "segment"
  | "transcribe"
  | "reason"
  | "parse"
  | "act"
  | "speak"
  | "review"
  | "play"
  | "pause";

export type Stage = {
  id: StageId;
  label: Localized;
  moduleTag: string;
  glyph: GlyphName;
  functional: {
    title: Localized;
    body: Localized;
    facts: { label: Localized; value: Localized }[];
  };
  technical: {
    body: Localized;
    module: string;
    inbound: Localized;
    outbound: Localized;
    events: string[];
    guard: Localized;
  };
};

export type TraceDirection = "up" | "down" | "local" | "state";

export type TraceRow = {
  stage: StageId;
  actor: Localized;
  direction: TraceDirection;
  event: string;
  detail: Localized;
};

export type Layer = {
  name: Localized;
  meta: Localized;
  items: Localized[];
};

export type Guard = {
  title: Localized;
  body: Localized;
};

export const FLOW_COPY = {
  eyebrow: { en: "Technical & functional flow", de: "Technischer & funktionaler Ablauf" },
  title: { en: "Inside the voice loop", de: "In der Sprachschleife" },
  lede: {
    en: "Follow one microphone stream through nine stages — from an AudioWorklet in the browser to notes, tasks and a local spoken reply — and see what each stage promises the operator and what it actually does in code.",
    de: "Folge einem Mikrofonstream durch neun Stufen — vom AudioWorklet im Browser bis zu Notizen, Aufgaben und einer lokal gesprochenen Antwort — und sieh, was jede Stufe dem Bediener verspricht und was sie im Code tatsächlich tut.",
  },
  play: { en: "Play the loop", de: "Ablauf abspielen" },
  pause: { en: "Pause the loop", de: "Ablauf pausieren" },
  clickHint: { en: "or click any stage", de: "oder eine Stufe anklicken" },
  pipelineTitle: { en: "The pipeline", de: "Die Pipeline" },
  pipelineSubtitle: { en: "Functional stages, technical homes", de: "Funktionale Stufen, technische Heimat" },
  stageWord: { en: "Stage", de: "Stufe" },
  functionalHeading: {
    en: "Functional · what the operator experiences",
    de: "Funktional · was der Bediener erlebt",
  },
  technicalHeading: { en: "Technical · what the code does", de: "Technisch · was der Code tut" },
  module: { en: "Module", de: "Modul" },
  inbound: { en: "Inbound", de: "Eingang" },
  outbound: { en: "Outbound", de: "Ausgang" },
  failurePath: { en: "Failure path.", de: "Fehlerpfad." },
  mapTitle: { en: "Technical map", de: "Technische Landkarte" },
  mapSubtitle: {
    en: "Where each stage lives and what it talks to",
    de: "Wo jede Stufe lebt und mit wem sie spricht",
  },
  localOnly: { en: "127.0.0.1 only", de: "Nur 127.0.0.1" },
  traceTitle: { en: "One utterance, end to end", de: "Eine Äußerung, von Anfang bis Ende" },
  traceSubtitle: {
    en: "The event trace for a single spoken line — focused rows follow the stage above",
    de: "Der Event-Verlauf für eine gesprochene Zeile — hervorgehobene Zeilen folgen der Stufe oben",
  },
  legendUp: { en: "↑ requests", de: "↑ Anfragen" },
  legendDown: { en: "↓ events", de: "↓ Events" },
  legendState: { en: "▣ state", de: "▣ Zustand" },
  guardsTitle: { en: "Guardrails", de: "Leitplanken" },
  guardsSubtitle: {
    en: "The constraints that keep a live local loop predictable",
    de: "Die Beschränkungen, die eine lokale Live-Schleife berechenbar halten",
  },
  limitsTitle: { en: "Deliberately out of scope in v0.1", de: "In v0.1 bewusst außen vor" },
  footnote: {
    en: "Mapped from the v0.1 vertical slice — single process, local-only, pre-1.0.",
    de: "Aus dem v0.1-Vertical-Slice abgeleitet — ein Prozess, nur lokal, Pre-1.0.",
  },
  docsLink: { en: "Architecture docs", de: "Architektur-Doku" },
} satisfies Record<string, Localized>;

export const STAGES: Stage[] = [
  {
    id: "open",
    label: { en: "Open", de: "Öffnen" },
    moduleTag: "ctra.main",
    glyph: "open",
    functional: {
      title: { en: "Pick up a session.", de: "Eine Sitzung aufnehmen." },
      body: {
        en: "The board lists every session with its transcript, reasoning and action counts. Opening one reconnects the live socket and restores the full persisted state before the first new word is spoken.",
        de: "Das Board listet jede Sitzung mit Transkript, Analyse und Aktionsanzahl. Beim Öffnen verbindet sich der Live-Socket neu und der vollständige gespeicherte Zustand ist da, bevor das erste neue Wort fällt.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: {
            en: "Open the dashboard, or create a session",
            de: "Dashboard öffnen oder eine Sitzung erstellen",
          },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "Engine badges, session state, previous transcript, reasoning and artifacts",
            de: "Engine-Badges, Sitzungsstatus, bisheriges Transkript, Analysen und Artefakte",
          },
        },
        {
          label: { en: "Persisted", de: "Gespeichert" },
          value: {
            en: "A sessions row plus per-session settings",
            de: "Eine sessions-Zeile plus sitzungsspezifische Einstellungen",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "The app factory's lifespan creates the data directory, opens SQLite in WAL mode, probes faster-whisper by import and Ollama through /api/tags, then builds a RuntimeHub. On connect the runtime starts its ASR worker and sends a full snapshot. REST handles CRUD, history and export.",
        de: "Der Lifespan der App-Factory legt das Datenverzeichnis an, öffnet SQLite im WAL-Modus, prüft faster-whisper per Import und Ollama über /api/tags und baut dann einen RuntimeHub. Beim Verbinden startet die Runtime ihren ASR-Worker und sendet einen vollständigen Snapshot. REST übernimmt CRUD, Verlauf und Export.",
      },
      module: "ctra.main · ctra.engines · ctra.api · ctra.store",
      inbound: {
        en: "GET /api/health · POST /api/sessions · WS /ws/{id}",
        de: "GET /api/health · POST /api/sessions · WS /ws/{id}",
      },
      outbound: {
        en: "session.snapshot · session.state · presence",
        de: "session.snapshot · session.state · presence",
      },
      events: ["session.snapshot", "session.state", "presence"],
      guard: {
        en: "Unknown session ids close the socket with 4404. A missing engine degrades the boot to a deterministic mock and explains itself in the health payload.",
        de: "Unbekannte Sitzungs-IDs schließen den Socket mit 4404. Fehlt eine Engine, startet der Boot mit einem deterministischen Mock und erklärt das im Health-Payload.",
      },
    },
  },
  {
    id: "capture",
    label: { en: "Capture", de: "Erfassen" },
    moduleTag: "audio.ts",
    glyph: "capture",
    functional: {
      title: { en: "Speak, or just watch.", de: "Sprechen — oder nur zusehen." },
      body: {
        en: "Start listening once and keep talking. The browser streams the microphone continuously; a second tab can attach to the same session as a viewer and still receive every update.",
        de: "Einmal Zuhören starten und weiterreden. Der Browser streamt das Mikrofon kontinuierlich; ein zweiter Tab kann derselben Sitzung als Zuschauer beitreten und bekommt trotzdem jedes Update.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "Start listening", de: "Zuhören starten" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "A live level meter and a VAD state that flips on speech",
            de: "Live-Pegelanzeige und ein VAD-Status, der bei Sprache umspringt",
          },
        },
        {
          label: { en: "Ephemeral", de: "Flüchtig" },
          value: {
            en: "Raw audio is never written to disk",
            de: "Rohes Audio wird nie auf Platte geschrieben",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "MicStream requests a mono stream with echo cancellation, noise suppression and AGC, opens an AudioContext at 16 kHz and loads the ctra-pcm AudioWorklet. The worklet resamples when the browser ignores the requested rate and packs int16 chunks at the session’s configured interval (100 ms by default), posting them off the React tree. The socket sends each chunk as a binary frame.",
        de: "MicStream fordert einen Mono-Stream mit Echounterdrückung, Rauschunterdrückung und AGC an, öffnet einen AudioContext mit 16 kHz und lädt das ctra-pcm-AudioWorklet. Das Worklet resampelt, wenn der Browser die angeforderte Rate ignoriert, und packt Int16-Chunks im konfigurierten Sitzungsintervall (standardmäßig 100 ms), die es außerhalb des React-Baums postet. Der Socket sendet jeden Chunk als Binärframe.",
      },
      module: "apps/dashboard/src/lib/audio.ts · public/pcm-worklet.js · useSession.ts",
      inbound: { en: "getUserMedia → AudioWorkletNode", de: "getUserMedia → AudioWorkletNode" },
      outbound: {
        en: "Binary WebSocket frames: mono int16 PCM at 16 kHz",
        de: "Binäre WebSocket-Frames: Mono-Int16-PCM mit 16 kHz",
      },
      events: ["control.reason", "control.update_settings", "control.ping"],
      guard: {
        en: "A closed socket stops capture. Audio never enters React state; only the throttled level event does.",
        de: "Ein geschlossener Socket stoppt die Aufnahme. Audio landet nie im React-State; nur das gedrosselte Level-Event tut das.",
      },
    },
  },
  {
    id: "segment",
    label: { en: "Segment", de: "Segmentieren" },
    moduleTag: "segmenter.py",
    glyph: "segment",
    functional: {
      title: { en: "Silence closes a thought.", de: "Stille schließt einen Gedanken." },
      body: {
        en: "An energy VAD cuts the stream into whole utterances instead of fixed windows. It keeps a little audio before the first phoneme, waits for a short quiet tail, and caps a single utterance at 15 seconds.",
        de: "Ein Energie-VAD schneidet den Stream in ganze Äußerungen statt in feste Fenster. Er behält etwas Audio vor dem ersten Phonem, wartet auf einen kurzen ruhigen Auslauf und begrenzt eine Äußerung auf 15 Sekunden.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "Speech followed by 650 ms of quiet", de: "Sprache, gefolgt von 650 ms Stille" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "The speaking indicator settles; a line is about to appear",
            de: "Der Sprachindikator beruhigt sich; gleich erscheint eine Zeile",
          },
        },
        {
          label: { en: "Bounds", de: "Grenzen" },
          value: {
            en: "240 ms pre-roll · 280 ms minimum speech · 15 s forced cut",
            de: "240 ms Vorlauf · 280 ms Mindestsprache · 15 s harter Schnitt",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "runtime.handle_audio wraps bytes in np.frombuffer(int16) and feeds EnergySegmenter. The segmenter evaluates 20 ms frames against an RMS threshold of 0.012, buffers pre-roll, tracks a silence run and force-cuts long speech. Finished Segment objects (pcm, start_ms, end_ms) go onto a bounded queue of 32.",
        de: "runtime.handle_audio packt Bytes in np.frombuffer(int16) und speist den EnergySegmenter. Der Segmenter bewertet 20-ms-Frames gegen eine RMS-Schwelle von 0,012, puffert Vorlauf, verfolgt eine Stille-Serie und schneidet lange Sprache hart ab. Fertige Segment-Objekte (pcm, start_ms, end_ms) gehen in eine begrenzte Warteschlange von 32.",
      },
      module: "services/core/src/ctra/audio/segmenter.py · runtime.handle_audio",
      inbound: { en: "Arbitrary-length int16 PCM frames", de: "Int16-PCM-Frames beliebiger Länge" },
      outbound: {
        en: "Segment(pcm, start_ms, end_ms) → asyncio.Queue(maxsize=32)",
        de: "Segment(pcm, start_ms, end_ms) → asyncio.Queue(maxsize=32)",
      },
      events: ["audio.level"],
      guard: {
        en: "Queue full: drop the oldest segment and emit warning instead of stalling the socket. Stop or disconnect flushes the in-flight utterance.",
        de: "Queue voll: das älteste Segment wird verworfen und ein warning gesendet, statt den Socket zu blockieren. Stop oder Disconnect spült die laufende Äußerung.",
      },
    },
  },
  {
    id: "transcribe",
    label: { en: "Transcribe", de: "Transkribieren" },
    moduleTag: "asr/*",
    glyph: "transcribe",
    functional: {
      title: {
        en: "Words appear, tagged with the engine.",
        de: "Wörter erscheinen, mit Engine-Kennzeichnung.",
      },
      body: {
        en: "One worker per session transcribes segments in order. The dashboard gives each line a timestamp and shows whether faster-whisper or the deterministic mock produced it.",
        de: "Ein Worker pro Sitzung transkribiert Segmente der Reihe nach. Das Dashboard gibt jeder Zeile einen Zeitstempel und zeigt, ob faster-whisper oder der deterministische Mock sie erzeugt hat.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "A segment leaves the queue", de: "Ein Segment verlässt die Warteschlange" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "A timestamped transcript line with language and latency",
            de: "Eine Zeitstempel-Transkriptzeile mit Sprache und Latenz",
          },
        },
        {
          label: { en: "Persisted", de: "Gespeichert" },
          value: {
            en: "An utterances row, written before the event is broadcast",
            de: "Eine utterances-Zeile, geschrieben vor dem Broadcast",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "The ASR worker pulls one segment at a time. FasterWhisperTranscriber loads its model lazily on first use (auto device, CPU int8 fallback), converts PCM to float and runs transcription in a worker thread. The text is trimmed; empty results are dropped. The utterance is committed to SQLite before the fan-out.",
        de: "Der ASR-Worker zieht jeweils ein Segment. FasterWhisperTranscriber lädt sein Modell beim ersten Einsatz (Auto-Device, CPU-Int8-Fallback), wandelt PCM in Float und führt die Transkription in einem Worker-Thread aus. Der Text wird getrimmt; leere Ergebnisse werden verworfen. Die Äußerung wird vor dem Fan-out in SQLite geschrieben.",
      },
      module: "ctra.asr.faster_whisper · ctra.asr.mock · runtime._asr_worker",
      inbound: { en: "Segment PCM + language hint", de: "Segment-PCM + Sprachhinweis" },
      outbound: {
        en: "utterance row: text, start/end ms, language, latency_ms",
        de: "utterance-Zeile: text, start/end ms, language, latency_ms",
      },
      events: ["utterance.final", "asr.status"],
      guard: {
        en: "Any ASR exception swaps the session to the mock transcriber, emits asr.status with degraded:true plus an error, and keeps the session alive.",
        de: "Jede ASR-Ausnahme schaltet die Sitzung auf den Mock-Transcriber um, sendet asr.status mit degraded:true plus error und hält die Sitzung am Leben.",
      },
    },
  },
  {
    id: "reason",
    label: { en: "Reason", de: "Analysieren" },
    moduleTag: "runtime.py",
    glyph: "reason",
    functional: {
      title: { en: "A local model reads the room.", de: "Ein lokales Modell liest den Raum." },
      body: {
        en: "After the conversation settles, the model reads the recent transcript and streams what matters and what should happen next. Tokens arrive one by one; only one reasoning pass runs per session.",
        de: "Wenn sich das Gespräch beruhigt, liest das Modell das aktuelle Transkript und streamt, was jetzt wichtig ist und was als Nächstes passieren sollte. Tokens kommen einzeln; pro Sitzung läuft nur ein Analyse-Durchgang.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: {
            en: "1500 ms after the last utterance, or Reason now",
            de: "1500 ms nach der letzten Äußerung oder „Jetzt analysieren“",
          },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "Streaming reasoning tokens with engine, model and latency",
            de: "Streamende Analyse-Tokens mit Engine, Modell und Latenz",
          },
        },
        {
          label: { en: "Persisted", de: "Gespeichert" },
          value: {
            en: "A reasoning row with trigger and optional operator prompt",
            de: "Eine reasoning-Zeile mit Auslöser und optionaler Bedienerfrage",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "Each utterance schedules a debounced pass; a newer utterance cancels the pending one. reason_now takes a per-session lock, selects the last context_utterances (8) with timestamps, appends an optional operator question and streams Ollama /api/chat with temperature 0.3 and num_predict 320. Chunks are broadcast as they arrive.",
        de: "Jede Äußerung plant einen entprellten Durchgang; eine neuere Äußerung bricht den wartenden ab. reason_now nimmt ein sitzungsweites Lock, wählt die letzten context_utterances (8) mit Zeitstempeln, hängt eine optionale Bedienerfrage an und streamt Ollama /api/chat mit Temperatur 0,3 und num_predict 320. Chunks werden sofort gesendet.",
      },
      module: "ctra.runtime · ctra.llm.ollama · ctra.llm.mock",
      inbound: {
        en: "Recent transcript + system prompt + optional prompt",
        de: "Aktuelles Transkript + System-Prompt + optionale Frage",
      },
      outbound: {
        en: "reasoning.delta* → persisted reasoning record",
        de: "reasoning.delta* → gespeicherter reasoning-Datensatz",
      },
      events: ["reasoning.start", "reasoning.delta", "reasoning.final", "reasoning.failed"],
      guard: {
        en: "LLM failure swaps to the mock reasoner, emits llm.status with degraded:true and reasoning.failed. The lock prevents interleaved passes.",
        de: "Ein LLM-Fehler schaltet auf den Mock-Reasoner um, sendet llm.status mit degraded:true und reasoning.failed. Das Lock verhindert verschachtelte Durchgänge.",
      },
    },
  },
  {
    id: "parse",
    label: { en: "Parse", de: "Parsen" },
    moduleTag: "llm/parse.py",
    glyph: "parse",
    functional: {
      title: {
        en: "The model proposes; it cannot act.",
        de: "Das Modell schlägt vor; es kann nicht handeln.",
      },
      body: {
        en: "Action proposals travel inside a fenced block in the reply. CTRA removes that block from the prose, keeps the valid objects and shows everything else as ordinary reasoning.",
        de: "Aktionsvorschläge reisen in einem eingezäunten Block in der Antwort. CTRA entfernt diesen Block aus der Prosa, behält die gültigen Objekte und zeigt alles andere als normale Analyse.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "The model reply finishes", de: "Die Modellantwort ist fertig" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "Clean reasoning text plus a pending-action count",
            de: "Sauberer Analyse-Text plus Anzahl ausstehender Aktionen",
          },
        },
        {
          label: { en: "Shape", de: "Form" },
          value: {
            en: "```actions [{ type, payload }]``` — at most four executed",
            de: "```actions [{ type, payload }]``` — höchstens vier werden ausgeführt",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "split_actions matches fenced ```actions or ```json blocks, JSON-parses each body and accepts a list or an object with an actions key. Well-formed items must carry a string type. Valid blocks are stripped from the prose; malformed blocks are left untouched.",
        de: "split_actions findet eingezäunte ```actions- oder ```json-Blöcke, parst jeden Body als JSON und akzeptiert eine Liste oder ein Objekt mit actions-Schlüssel. Gültige Einträge brauchen einen String als type. Gültige Blöcke werden aus der Prosa entfernt; fehlerhafte bleiben unangetastet.",
      },
      module: "ctra.llm.parse.split_actions",
      inbound: { en: "Accumulated model text", de: "Aufgesammelter Modelltext" },
      outbound: {
        en: "Clean prose + [{ type, payload }]",
        de: "Saubere Prosa + [{ type, payload }]",
      },
      events: ["reasoning.final.pending_actions"],
      guard: {
        en: "The parser is permissive by design; the executor is the security boundary and validates every payload.",
        de: "Der Parser ist absichtlich nachsichtig; der Executor ist die Sicherheitsgrenze und validiert jede Payload.",
      },
    },
  },
  {
    id: "act",
    label: { en: "Act", de: "Handeln" },
    moduleTag: "actions.py",
    glyph: "act",
    functional: {
      title: { en: "Notes and tasks. Nothing else.", de: "Notizen und Aufgaben. Sonst nichts." },
      body: {
        en: "Valid proposals become artifacts in the session. Each action shows its status and the artifact it produced, inline with the event that created it.",
        de: "Gültige Vorschläge werden zu Artefakten in der Sitzung. Jede Aktion zeigt ihren Status und das erzeugte Artefakt — direkt beim Event, das sie erzeugt hat.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "A parsed action proposal", de: "Ein geparster Aktionsvorschlag" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "Action cards moving proposed → executed or rejected",
            de: "Aktionskarten von proposed → executed oder rejected",
          },
        },
        {
          label: { en: "Persisted", de: "Gespeichert" },
          value: {
            en: "An actions row plus a notes or tasks artifact",
            de: "Eine actions-Zeile plus ein Notiz- oder Aufgaben-Artefakt",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "Each proposal is inserted as proposed and broadcast, then passed to ActionExecutor. note.add and task.create validate and trim their payloads, write an artifact and update the action to executed or rejected. action.executed carries the artifact inline, so the client needs no follow-up fetch.",
        de: "Jeder Vorschlag wird als proposed eingefügt und gesendet, dann an den ActionExecutor übergeben. note.add und task.create validieren und trimmen ihre Payloads, schreiben ein Artefakt und setzen die Aktion auf executed oder rejected. action.executed enthält das Artefakt inline, der Client braucht keinen Nachlade-Request.",
      },
      module: "ctra.actions.ActionExecutor · ctra.store",
      inbound: { en: "{ type, payload }", de: "{ type, payload }" },
      outbound: {
        en: "actions row (proposed → executed | rejected) + artifacts row",
        de: "actions-Zeile (proposed → executed | rejected) + artifacts-Zeile",
      },
      events: ["action.proposed", "action.executed"],
      guard: {
        en: "No shell and no network. Unknown types and invalid payloads persist as rejected. Notes cap at 4000 characters, task titles at 300.",
        de: "Keine Shell, kein Netzwerk. Unbekannte Typen und ungültige Payloads werden als rejected gespeichert. Notizen sind auf 4000 Zeichen begrenzt, Aufgabentitel auf 300.",
      },
    },
  },
  {
    id: "speak",
    label: { en: "Speak", de: "Vorlesen" },
    moduleTag: "tts/*",
    glyph: "speak",
    functional: {
      title: {
        en: "The answer leaves the screen.",
        de: "Die Antwort verlässt den Bildschirm.",
      },
      body: {
        en: "When voice replies are on, the reasoning text is synthesized locally and streamed back as a WAV. Only one reply is active at a time; a newer one replaces the old, and Stop silences every connected client.",
        de: "Ist die Sprachausgabe aktiv, wird der Analyse-Text lokal synthetisiert und als WAV zurückgestreamt. Es ist immer nur eine Antwort aktiv; eine neuere ersetzt die alte und „Stopp“ beendet die Wiedergabe auf allen verbundenen Clients.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: {
            en: "Reasoning completes with voice on, or press Speak on any reply",
            de: "Analyse endet bei aktiver Stimme oder „Vorlesen“ an einer Antwort",
          },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "A speaking indicator, a replay button per reply, and audio in the session language",
            de: "Sprachindikator, Vorlesen-Knopf pro Antwort und Audio in der Sitzungssprache",
          },
        },
        {
          label: { en: "Local", de: "Lokal" },
          value: {
            en: "say / espeak-ng writes a temp WAV; text never reaches a cloud voice",
            de: "say / espeak-ng schreibt ein temporäres WAV; Text erreicht keine Cloud-Stimme",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "runtime.speak_now takes the clean reply, caps it at CTRA_TTS_MAX_CHARS, resolves the session language and calls the speech synthesizer. macOS say and Linux espeak-ng write a 22 kHz WAV; the mock renders a deterministic tone. A speech.start event precedes the speech.final payload, which carries base64 audio for every client to play.",
        de: "runtime.speak_now nimmt die saubere Antwort, begrenzt sie auf CTRA_TTS_MAX_CHARS, ermittelt die Sitzungssprache und ruft den Synthesizer auf. macOS say und Linux espeak-ng schreiben ein 22-kHz-WAV; der Mock erzeugt einen deterministischen Ton. Ein speech.start-Event geht dem speech.final-Payload voraus, das Base64-Audio für alle Clients enthält.",
      },
      module: "ctra.runtime · ctra.tts.say · ctra.tts.espeak · ctra.tts.mock",
      inbound: {
        en: "Clean reasoning text + language + optional voice",
        de: "Sauberer Analyse-Text + Sprache + optionale Stimme",
      },
      outbound: {
        en: "speech.start · speech.final (base64 WAV) · speech.stopped",
        de: "speech.start · speech.final (Base64-WAV) · speech.stopped",
      },
      events: ["speech.start", "speech.final", "speech.failed", "speech.stopped"],
      guard: {
        en: "A missing voice binary degrades to the mock and emits tts.status. A new reply or Stop bumps a generation counter so stale audio is dropped; long replies are truncated before synthesis.",
        de: "Fehlt die Stimmen-Binary, wird auf den Mock degradiert und tts.status gesendet. Eine neue Antwort oder „Stopp“ erhöht einen Generationszähler, damit veraltetes Audio verworfen wird; lange Antworten werden vor der Synthese gekürzt.",
      },
    },
  },
  {
    id: "review",
    label: { en: "Review", de: "Nachsehen" },
    moduleTag: "dashboard",
    glyph: "review",
    functional: {
      title: { en: "Keep the receipt.", de: "Den Beleg behalten." },
      body: {
        en: "Transcript, reasoning, actions and artifacts stay in one place. Refresh, reopen or export at any time; a viewer tab sees exactly what the microphone tab sees.",
        de: "Transkript, Analyse, Aktionen und Artefakte bleiben an einem Ort. Jederzeit aktualisieren, neu öffnen oder exportieren; ein Zuschauer-Tab sieht genau dasselbe wie der Mikrofon-Tab.",
      },
      facts: [
        {
          label: { en: "Trigger", de: "Auslöser" },
          value: { en: "Any time, or Export", de: "Jederzeit oder Export" },
        },
        {
          label: { en: "You see", de: "Du siehst" },
          value: {
            en: "Four synced panels and a Markdown download",
            de: "Vier synchronisierte Panels und ein Markdown-Download",
          },
        },
        {
          label: { en: "Replay", de: "Replay" },
          value: {
            en: "session.snapshot rebuilds the whole view",
            de: "session.snapshot baut die ganze Ansicht neu auf",
          },
        },
      ],
    },
    technical: {
      body: {
        en: "The dashboard reducer folds every server event into transcript, reasoning, actions and artifacts. REST history and Markdown export read the same SQLite rows. Connected clients share the fan-out; send paths are serialized per connection.",
        de: "Der Dashboard-Reducer faltet jedes Server-Event in Transkript, Analyse, Aktionen und Artefakte. REST-Verlauf und Markdown-Export lesen dieselben SQLite-Zeilen. Verbundene Clients teilen sich den Fan-out; Sendepfade sind pro Verbindung serialisiert.",
      },
      module: "apps/dashboard (React Router) · ctra.api",
      inbound: {
        en: "WS events · GET /api/sessions/{id} · GET /export",
        de: "WS-Events · GET /api/sessions/{id} · GET /export",
      },
      outbound: {
        en: "Rendered panels · Markdown export",
        de: "Gerenderte Panels · Markdown-Export",
      },
      events: ["session.snapshot", "session.state", "presence"],
      guard: {
        en: "Reconnect backs off exponentially. Unknown sessions return 404 over REST or close the socket with 4404. Export is read-only.",
        de: "Reconnect backt exponentiell ab. Unbekannte Sitzungen liefern 404 (REST) oder schließen den Socket mit 4404. Export ist schreibgeschützt.",
      },
    },
  },
];

export const TRACE: TraceRow[] = [
  {
    stage: "capture",
    actor: { en: "Browser → Core", de: "Browser → Core" },
    direction: "up",
    event: "binary PCM",
    detail: {
      en: "100 ms int16 frames, mono, 16 kHz, over the session socket",
      de: "100-ms-Int16-Frames, mono, 16 kHz, über den Sitzungs-Socket",
    },
  },
  {
    stage: "segment",
    actor: { en: "Core · Segmenter", de: "Core · Segmenter" },
    direction: "local",
    event: "push(pcm)",
    detail: {
      en: "20 ms frames · RMS ≥ 0.012 · 240 ms pre-roll · 650 ms hangover · 15 s cap",
      de: "20-ms-Frames · RMS ≥ 0,012 · 240 ms Vorlauf · 650 ms Nachlauf · 15 s Grenze",
    },
  },
  {
    stage: "segment",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "audio.level",
    detail: {
      en: "rms + speaking, throttled to once per 200 ms",
      de: "rms + speaking, gedrosselt auf einmal pro 200 ms",
    },
  },
  {
    stage: "transcribe",
    actor: { en: "Core · ASR worker", de: "Core · ASR-Worker" },
    direction: "local",
    event: "transcribe(segment)",
    detail: {
      en: "faster-whisper in a thread, or the deterministic mock",
      de: "faster-whisper in einem Thread oder der deterministische Mock",
    },
  },
  {
    stage: "transcribe",
    actor: { en: "Core → SQLite", de: "Core → SQLite" },
    direction: "state",
    event: "INSERT utterance",
    detail: {
      en: "text, start_ms, end_ms, language, latency_ms",
      de: "text, start_ms, end_ms, language, latency_ms",
    },
  },
  {
    stage: "transcribe",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "utterance.final",
    detail: {
      en: "the saved utterance is fanned out to every connection",
      de: "Die gespeicherte Äußerung wird an alle Verbindungen verteilt",
    },
  },
  {
    stage: "reason",
    actor: { en: "Core · Debounce", de: "Core · Debounce" },
    direction: "local",
    event: "sleep(1500 ms)",
    detail: {
      en: "a newer utterance cancels the pending pass",
      de: "Eine neuere Äußerung bricht den wartenden Durchgang ab",
    },
  },
  {
    stage: "reason",
    actor: { en: "Core → Ollama", de: "Core → Ollama" },
    direction: "up",
    event: "POST /api/chat",
    detail: {
      en: "stream:true · temperature 0.3 · num_predict 320",
      de: "stream:true · Temperatur 0,3 · num_predict 320",
    },
  },
  {
    stage: "reason",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "reasoning.start / delta",
    detail: {
      en: "start once, then each token chunk as it arrives",
      de: "einmal start, dann jeder Token-Chunk bei Ankunft",
    },
  },
  {
    stage: "reason",
    actor: { en: "Core → SQLite", de: "Core → SQLite" },
    direction: "state",
    event: "INSERT reasoning",
    detail: {
      en: "engine, model, trigger, prompt, latency_ms",
      de: "engine, model, trigger, prompt, latency_ms",
    },
  },
  {
    stage: "reason",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "reasoning.final",
    detail: {
      en: "clean text plus the pending_actions count",
      de: "sauberer Text plus pending_actions-Anzahl",
    },
  },
  {
    stage: "parse",
    actor: { en: "Core · Parser", de: "Core · Parser" },
    direction: "local",
    event: "split_actions(reply)",
    detail: {
      en: "strip fenced actions, keep well-formed objects",
      de: "eingezäunte Aktionen entfernen, gültige Objekte behalten",
    },
  },
  {
    stage: "act",
    actor: { en: "Core → SQLite", de: "Core → SQLite" },
    direction: "state",
    event: "INSERT action + artifact",
    detail: {
      en: "proposed → executed | rejected; note or task",
      de: "proposed → executed | rejected; Notiz oder Aufgabe",
    },
  },
  {
    stage: "act",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "action.proposed / executed",
    detail: {
      en: "the artifact is inlined in action.executed",
      de: "Das Artefakt ist in action.executed eingebettet",
    },
  },
  {
    stage: "speak",
    actor: { en: "Core · Synthesizer", de: "Core · Synthesizer" },
    direction: "local",
    event: "synthesize(reply)",
    detail: {
      en: "say / espeak-ng writes a WAV; the mock emits a deterministic tone",
      de: "say / espeak-ng schreibt ein WAV; der Mock erzeugt einen deterministischen Ton",
    },
  },
  {
    stage: "speak",
    actor: { en: "Core → Clients", de: "Core → Clients" },
    direction: "down",
    event: "speech.start / speech.final",
    detail: {
      en: "base64 WAV + language + voice; a newer reply cancels the old one",
      de: "Base64-WAV + Sprache + Stimme; eine neuere Antwort bricht die alte ab",
    },
  },
  {
    stage: "review",
    actor: { en: "Clients", de: "Clients" },
    direction: "down",
    event: "reducer + export",
    detail: {
      en: "panels and Markdown read the same persisted rows",
      de: "Panels und Markdown lesen dieselben gespeicherten Zeilen",
    },
  },
];

export const LAYERS: Layer[] = [
  {
    name: { en: "Browser", de: "Browser" },
    meta: { en: "apps/dashboard · React 19 + Vite", de: "apps/dashboard · React 19 + Vite" },
    items: [
      { en: "Router shell", de: "Router-Shell" },
      { en: "AudioWorklet · 16 kHz", de: "AudioWorklet · 16 kHz" },
      { en: "Transcript · reasoning · actions", de: "Transkript · Analyse · Aktionen" },
      { en: "Voice playback · replay · stop", de: "Sprachwiedergabe · Replay · Stopp" },
      { en: "Settings + export", de: "Einstellungen + Export" },
    ],
  },
  {
    name: { en: "Transport", de: "Transport" },
    meta: { en: "one socket per session", de: "ein Socket pro Sitzung" },
    items: [
      {
        en: "WS /ws/{session_id} — audio up, events down",
        de: "WS /ws/{session_id} — Audio hoch, Events runter",
      },
      {
        en: "REST /api — sessions · models · reason · export",
        de: "REST /api — Sitzungen · Modelle · Analyse · Export",
      },
      { en: "Binary PCM + JSON control", de: "Binäres PCM + JSON-Kontrolle" },
    ],
  },
  {
    name: { en: "Core", de: "Core" },
    meta: { en: "FastAPI · one process · RuntimeHub", de: "FastAPI · ein Prozess · RuntimeHub" },
    items: [
      { en: "EnergySegmenter", de: "EnergySegmenter" },
      { en: "ASR worker · queue 32", de: "ASR-Worker · Queue 32" },
      { en: "Debounce + reason lock", de: "Debounce + Reason-Lock" },
      { en: "ActionExecutor", de: "ActionExecutor" },
      { en: "SpeechSynthesizer + cancel", de: "SpeechSynthesizer + Abbruch" },
      { en: "Connection fan-out", de: "Connection-Fan-out" },
      { en: "SQLite Store", de: "SQLite-Store" },
    ],
  },
  {
    name: { en: "Local engines", de: "Lokale Engines" },
    meta: { en: "lazy, swappable, mockable", de: "lazy, austauschbar, mockbar" },
    items: [
      { en: "faster-whisper · CTranslate2", de: "faster-whisper · CTranslate2" },
      { en: "Ollama · /api/chat stream", de: "Ollama · /api/chat-Stream" },
      { en: "say · espeak-ng · mock TTS", de: "say · espeak-ng · Mock-TTS" },
      { en: "mock ASR · mock reasoner", de: "Mock-ASR · Mock-Reasoner" },
    ],
  },
  {
    name: { en: "State", de: "Zustand" },
    meta: { en: "SQLite · WAL · ./data/ctra.db", de: "SQLite · WAL · ./data/ctra.db" },
    items: [
      { en: "sessions", de: "sessions" },
      { en: "utterances", de: "utterances" },
      { en: "reasoning", de: "reasoning" },
      { en: "actions", de: "actions" },
      { en: "artifacts", de: "artifacts" },
    ],
  },
];

export const STATS: { value: string; label: Localized }[] = [
  { value: "16 kHz", label: { en: "mono int16 PCM", de: "Mono-Int16-PCM" } },
  { value: "1 socket", label: { en: "per session, multiplexed", de: "pro Sitzung, gemultiplext" } },
  { value: "32", label: { en: "segment queue", de: "Segment-Warteschlange" } },
  { value: "1500 ms", label: { en: "reasoning debounce", de: "Reasoning-Debounce" } },
  { value: "2", label: { en: "action types", de: "Aktionstypen" } },
  { value: "3", label: { en: "local engines", de: "lokale Engines" } },
  { value: "5", label: { en: "SQLite tables", de: "SQLite-Tabellen" } },
  { value: "9", label: { en: "pipeline stages", de: "Pipeline-Stufen" } },
];

export const GUARDS: Guard[] = [
  {
    title: { en: "Bounded queues", de: "Begrenzte Warteschlangen" },
    body: {
      en: "32 segments per session. When the queue fills, the oldest segment is dropped and a warning is broadcast — audio never stalls the socket.",
      de: "32 Segmente pro Sitzung. Ist die Queue voll, wird das älteste Segment verworfen und ein warning gesendet — Audio blockiert nie den Socket.",
    },
  },
  {
    title: { en: "Debounced reasoning", de: "Entprelltes Reasoning" },
    body: {
      en: "A 1.5 s quiet window, cancellable by newer speech. Manual passes serialize behind a per-session lock, so two passes cannot interleave.",
      de: "Ein Ruhefenster von 1,5 s, abbrechbar durch neuere Sprache. Manuelle Durchgänge serialisieren hinter einem sitzungsweiten Lock, damit sich zwei nicht überlagern.",
    },
  },
  {
    title: { en: "Fan-out without coupling", de: "Fan-out ohne Kopplung" },
    body: {
      en: "Every client receives every event. A viewer-only tab needs no microphone; dead sockets are removed on send failure.",
      de: "Jeder Client bekommt jedes Event. Ein reiner Zuschauer-Tab braucht kein Mikrofon; tote Sockets werden beim Senden entfernt.",
    },
  },
  {
    title: { en: "Degrade, don't die", de: "Degradieren, nicht sterben" },
    body: {
      en: "Engines are probed at boot and can fail over per session to deterministic mocks, with status events explaining exactly why.",
      de: "Engines werden beim Start geprüft und können pro Sitzung auf deterministische Mocks ausweichen — mit Status-Events, die den Grund nennen.",
    },
  },
  {
    title: { en: "Tiny action contract", de: "Winziger Aktionsvertrag" },
    body: {
      en: "Only note.add and task.create, at most four per pass, with validated payloads. No shell, no network, no hidden tools.",
      de: "Nur note.add und task.create, höchstens vier pro Durchgang, mit validierten Payloads. Keine Shell, kein Netzwerk, keine versteckten Tools.",
    },
  },
  {
    title: { en: "Cancel before overlap", de: "Abbruch vor Überlappung" },
    body: {
      en: "Voice replies are serialized and generation-checked. A newer reply, a Stop click or turning voice off invalidates the in-flight synthesis so stale audio never plays.",
      de: "Sprachantworten sind serialisiert und generationsgeprüft. Eine neuere Antwort, „Stopp“ oder das Ausschalten der Stimme invalidiert die laufende Synthese, damit kein veraltetes Audio abgespielt wird.",
    },
  },
  {
    title: { en: "Local by construction", de: "Lokal durch Konstruktion" },
    body: {
      en: "Everything binds to 127.0.0.1. v0.1 is single-process and unauthenticated; the gaps are explicit roadmap items.",
      de: "Alles bindet an 127.0.0.1. v0.1 ist ein Prozess und ohne Auth; die Lücken stehen explizit auf der Roadmap.",
    },
  },
];

export const LIMITS: Localized[] = [
  { en: "partial transcripts", de: "Teiltranskripte" },
  { en: "diarization", de: "Diarisierung" },
  { en: "wake word", de: "Wake Word" },
  { en: "streaming voice chunks", de: "gestreamte Sprach-Chunks" },
  { en: "external connectors", de: "externe Konnektoren" },
  { en: "auth & multi-user", de: "Auth & Mehrbenutzer" },
];
