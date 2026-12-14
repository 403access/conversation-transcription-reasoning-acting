import { Fragment, useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Dropdown, type DropdownOption } from "../components/Dropdown";
import { Icon } from "../components/Icon";
import { ModelPreview, type PreviewTarget } from "../components/ModelPreview";
import { api } from "../lib/api";
import { formatBytes, languageFlag, languageName } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { getExpectedLanguage, storeExpectedLanguage } from "../lib/preferences";
import type {
  AsrCatalogEntry,
  ModelsResponse,
  SupportingModel,
  VoiceInfo,
} from "../lib/protocol";
import { voiceKind, voiceKindEmoji, type VoiceKind } from "../lib/voices";

type PullState = {
  model: string;
  status: string;
  completed: number;
  total: number;
};

type SortMode = "name" | "name-desc" | "active" | "language" | "recommended";

type GroupMode = "none" | "language" | "kind";

const SHERPA_MODEL = "parakeet-tdt-0.6b-v3";

function capabilityLabel(capability: string): string {
  const labels: Record<string, string> = {
    tools: "tools",
    thinking: "thinking",
    vision: "vision",
    audio: "audio",
    json: "JSON",
  };
  return labels[capability] ?? capability;
}

function sortItems<T>(
  items: T[],
  mode: SortMode,
  getName: (item: T) => string,
  isActive: (item: T) => boolean,
  getGroup?: (item: T) => string,
  isRecommended?: (item: T) => boolean,
): T[] {
  const list = [...items];
  list.sort((a, b) => {
    if (mode === "recommended" && isRecommended) {
      const delta = Number(isRecommended(b)) - Number(isRecommended(a));
      if (delta !== 0) return delta;
    } else if (mode === "active") {
      const delta = Number(isActive(b)) - Number(isActive(a));
      if (delta !== 0) return delta;
    } else if (mode === "language" && getGroup) {
      const delta = (getGroup(a) || "").localeCompare(getGroup(b) || "", undefined, {
        sensitivity: "base",
      });
      if (delta !== 0) return delta;
    }
    const cmp = getName(a).localeCompare(getName(b), undefined, {
      numeric: true,
      sensitivity: "base",
    });
    return mode === "name-desc" ? -cmp : cmp;
  });
  return list;
}

function matchesQuery(
  query: string,
  ...values: (string | null | undefined)[]
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return values.some((value) => value?.toLowerCase().includes(needle));
}

function ModelToolbar({
  query,
  onQuery,
  sort,
  onSort,
  sortOptions,
  filter,
  onFilter,
  filterOptions,
  group,
}: {
  query: string;
  onQuery: (value: string) => void;
  sort: SortMode;
  onSort: (value: SortMode) => void;
  sortOptions: DropdownOption[];
  filter: string;
  onFilter: (value: string) => void;
  filterOptions: DropdownOption[];
  group?: {
    value: string;
    onChange: (value: string) => void;
    options: DropdownOption[];
  };
}) {
  const { t } = useI18n();
  return (
    <div className="model-toolbar">
      <input
        type="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder={t("models.search")}
        aria-label={t("models.search")}
        spellCheck={false}
      />
      <Dropdown
        label={t("models.sort")}
        menuTitle={t("models.sort.by")}
        value={sort}
        options={sortOptions}
        onChange={(value) => onSort(value as SortMode)}
        triggerIcon="sort"
      />
      <Dropdown
        label={t("models.filter")}
        menuTitle={t("models.filter.by")}
        value={filter}
        options={filterOptions}
        onChange={onFilter}
        triggerIcon="filter"
        align="end"
        searchable
      />
      {group ? (
        <div className="model-toolbar-group">
          <Dropdown
            label={t("models.groupBy")}
            menuTitle={t("models.groupBy")}
            prefix={t("models.groupBy")}
            value={group.value}
            options={group.options}
            onChange={group.onChange}
            triggerIcon="layers"
          />
        </div>
      ) : null}
    </div>
  );
}

export function ModelsPage() {
  const { t, lang } = useI18n();
  const { pathname } = useLocation();
  const activeTab: "overview" | "stt" | "llm" | "tts" | "support" =
    pathname.endsWith("/reasoning")
      ? "llm"
      : pathname.endsWith("/tts")
        ? "tts"
        : pathname.endsWith("/stt")
          ? "stt"
          : pathname.endsWith("/support")
            ? "support"
            : "overview";
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pullInput, setPullInput] = useState("");
  const [pull, setPull] = useState<PullState | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [sttQuery, setSttQuery] = useState("");
  const [sttSort, setSttSort] = useState<SortMode>("name");
  const [sttFilter, setSttFilter] = useState("all");
  const [llmQuery, setLlmQuery] = useState("");
  const [llmSort, setLlmSort] = useState<SortMode>("recommended");
  const [llmFilter, setLlmFilter] = useState("all");
  const [ttsQuery, setTtsQuery] = useState("");
  const [ttsSort, setTtsSort] = useState<SortMode>("name");
  const [ttsFilter, setTtsFilter] = useState("all");
  const [ttsGroup, setTtsGroup] = useState<GroupMode>("language");
  const [supportQuery, setSupportQuery] = useState("");
  const [supportSort, setSupportSort] = useState<
    "category" | "name" | "name-desc" | "recommended"
  >("category");
  const [supportFilter, setSupportFilter] = useState<
    "all" | "recommended" | "german" | "pullable" | "installed"
  >("all");
  const [supportGroup, setSupportGroup] = useState<"category" | "status" | "none">(
    "category",
  );
  const [expectedLanguage, setExpectedLanguage] = useState<string | null>(
    () => getExpectedLanguage(lang),
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setModels(await api.models());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sessions.coreDown.title"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setExpectedLanguage(getExpectedLanguage(lang));
  }, [lang]);

  const startPull = async (rawModel: string) => {
    const model = rawModel.trim();
    if (!model || pull !== null) return;
    setPullError(null);
    setPull({ model, status: t("models.pull.starting"), completed: 0, total: 0 });
    try {
      await api.pullModel(model, (event) => {
        if (event.type === "progress") {
          setPull({
            model,
            status: event.status || t("models.pull.starting"),
            completed: event.completed ?? 0,
            total: event.total ?? 0,
          });
        } else if (event.type === "done") {
          setModels((current) =>
            current ? { ...current, ollama_models: event.models } : current,
          );
        }
      });
      setPullInput("");
      await load();
    } catch (err) {
      setPullError(err instanceof Error ? err.message : t("models.pull.failed"));
    } finally {
      setPull(null);
    }
  };

  const installed = models?.ollama_models ?? [];
  const llmCatalog = models?.llm_catalog ?? [];
  const llmMeta = new Map(llmCatalog.map((entry) => [entry.id, entry]));
  const llmOrder = new Map(llmCatalog.map((entry, index) => [entry.id, index]));
  const suggestions = (models?.llm_suggestions ?? [])
    .filter((model) => !installed.includes(model))
    .sort(
      (a, b) =>
        Number(Boolean(llmMeta.get(b)?.recommended)) -
          Number(Boolean(llmMeta.get(a)?.recommended)) ||
        (llmOrder.get(a) ?? 999) - (llmOrder.get(b) ?? 999),
    );
  const voices = models?.tts.voices ?? [];
  const pulling = pull !== null;
  const asrCatalog = models?.asr_catalog ?? [];
  const asrMeta = new Map<string, AsrCatalogEntry>(
    asrCatalog.map((entry) => [entry.id, entry]),
  );
  const asrChoices = asrCatalog.length
    ? asrCatalog.map((entry) => entry.id)
    : (models?.asr_models ?? []);
  const supporting = models?.supporting_models ?? [];
  const supportingByCategory = supporting.reduce<Map<string, SupportingModel[]>>(
    (groups, entry) => {
      const bucket = groups.get(entry.category) ?? [];
      bucket.push(entry);
      groups.set(entry.category, bucket);
      return groups;
    },
    new Map(),
  );
  const supportingCategories = [
    "embedding",
    "reranker",
    "vad",
    "diarization",
    "tts",
    "stt",
  ].filter((category) => supportingByCategory.has(category));
  const supportStatusOf = (entry: SupportingModel): "installed" | "pullable" | "candidate" =>
    entry.installed ? "installed" : entry.installable ? "pullable" : "candidate";
  const supportFilterOptions: DropdownOption[] = [
    {
      value: "all",
      label: t("models.filter.all"),
      icon: "layers",
      count: supporting.length,
    },
    {
      value: "recommended",
      label: t("models.filter.recommended"),
      icon: "sparkles",
      count: supporting.filter((entry) => entry.recommended).length,
    },
    {
      value: "german",
      label: t("models.filter.german"),
      icon: "globe",
      count: supporting.filter((entry) => entry.german).length,
    },
    {
      value: "pullable",
      label: t("models.supporting.filter.pullable"),
      icon: "download",
      count: supporting.filter((entry) => entry.installable).length,
    },
    {
      value: "installed",
      label: t("models.filter.installed"),
      icon: "check",
      count: supporting.filter((entry) => entry.installed).length,
    },
  ];
  const supportSortOptions: DropdownOption[] = [
    {
      value: "category",
      label: t("models.supporting.sort.category"),
      icon: "layers",
    },
    { value: "name", label: t("models.sort.name"), icon: "sortAsc" },
    { value: "name-desc", label: t("models.sort.nameDesc"), icon: "sortDesc" },
    {
      value: "recommended",
      label: t("models.sort.recommended"),
      icon: "sparkles",
    },
  ];
  const supportGroupOptions: DropdownOption[] = [
    {
      value: "category",
      label: t("models.supporting.group.category"),
      icon: "layers",
    },
    { value: "status", label: t("models.supporting.group.status"), icon: "chip" },
    { value: "none", label: t("models.group.none"), icon: "note" },
  ];
  const visibleSupporting = supporting.filter((entry) => {
    if (!matchesQuery(
      supportQuery,
      entry.name,
      entry.provider,
      entry.license,
      entry.description,
      entry.german_note,
      entry.category_title,
      entry.size,
      entry.context,
    )) {
      return false;
    }
    if (supportFilter === "recommended" && !entry.recommended) return false;
    if (supportFilter === "german" && !entry.german) return false;
    if (supportFilter === "pullable" && !entry.installable) return false;
    if (supportFilter === "installed" && !entry.installed) return false;
    return true;
  });
  const sortedSupporting = [...visibleSupporting].sort((a, b) => {
    if (supportSort === "recommended") {
      const delta = Number(b.recommended) - Number(a.recommended);
      if (delta !== 0) return delta;
    }
    if (supportSort === "category") {
      const delta =
        supportingCategories.indexOf(a.category) - supportingCategories.indexOf(b.category);
      if (delta !== 0) return delta;
    }
    const cmp = a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    });
    return supportSort === "name-desc" ? -cmp : cmp;
  });
  const supportGroups =
    supportGroup === "none"
      ? [{ key: "all", label: "", entries: sortedSupporting }]
      : supportGroup === "status"
        ? (["installed", "pullable", "candidate"] as const)
            .map((status) => ({
              key: status,
              label: t(`models.supporting.status.${status}` as "models.supporting.status.installed"),
              entries: sortedSupporting.filter(
                (entry) => supportStatusOf(entry) === status,
              ),
            }))
            .filter((group) => group.entries.length > 0)
        : supportingCategories
            .map((category) => ({
              key: category,
              label: t(
                `models.supporting.category.${category}` as "models.supporting.category.embedding",
              ),
              entries: sortedSupporting.filter((entry) => entry.category === category),
            }))
            .filter((group) => group.entries.length > 0);
  const supportFiltered =
    Boolean(supportQuery.trim()) || supportFilter !== "all" || supportGroup !== "category";

  const activeAsr = models?.asr.model;
  const previewAsrModel =
    activeAsr && asrChoices.includes(activeAsr)
      ? activeAsr
      : asrChoices.includes("base")
        ? "base"
        : (asrChoices[0] ?? "base");
  const pullPercent =
    pull && pull.total > 0
      ? Math.min(100, Math.round((pull.completed / pull.total) * 100))
      : null;

  const sortOptions: DropdownOption[] = [
    { value: "recommended", label: t("models.sort.recommended"), icon: "sparkles" },
    { value: "name", label: t("models.sort.name"), icon: "sortAsc" },
    { value: "name-desc", label: t("models.sort.nameDesc"), icon: "sortDesc" },
    { value: "active", label: t("models.sort.active"), icon: "bolt" },
  ];
  const expectedLanguageOptions: DropdownOption[] = (
    models?.asr_languages?.length ? models.asr_languages : [null]
  ).map((code) =>
    code
      ? { value: code, label: languageName(code, lang), icon: "globe" }
      : { value: "auto", label: t("common.auto"), icon: "layers" },
  );
  const changeExpectedLanguage = (value: string) => {
    const next = value === "auto" ? null : value;
    setExpectedLanguage(next);
    storeExpectedLanguage(next);
  };
  const voiceSortOptions: DropdownOption[] = [
    { value: "name", label: t("models.sort.name"), icon: "sortAsc" },
    { value: "name-desc", label: t("models.sort.nameDesc"), icon: "sortDesc" },
    { value: "language", label: t("models.sort.language"), icon: "globe" },
  ];
  const sttFilterOptions: DropdownOption[] = [
    {
      value: "all",
      label: t("models.filter.all"),
      icon: "layers",
      count: asrChoices.length,
    },
    {
      value: "multilingual",
      label: t("models.filter.multilingual"),
      icon: "globe",
      count: asrChoices.filter((model) => {
        const info = asrMeta.get(model);
        return info ? info.multilingual : !model.endsWith(".en");
      }).length,
    },
    {
      value: "english",
      label: t("models.filter.english"),
      icon: "note",
      count: asrChoices.filter((model) => {
        const info = asrMeta.get(model);
        return info ? !info.multilingual : model.endsWith(".en");
      }).length,
    },
    {
      value: "active",
      label: t("models.filter.active"),
      icon: "bolt",
      count: activeAsr && asrChoices.includes(activeAsr) ? 1 : 0,
    },
  ];
  const llmFilterOptions: DropdownOption[] = [
    {
      value: "all",
      label: t("models.filter.all"),
      icon: "layers",
      count: installed.length + suggestions.length,
    },
    {
      value: "installed",
      label: t("models.filter.installed"),
      icon: "download",
      count: installed.length,
    },
    {
      value: "suggested",
      label: t("models.filter.suggested"),
      icon: "sparkles",
      count: suggestions.length,
    },
    {
      value: "active",
      label: t("models.filter.active"),
      icon: "bolt",
      count: models?.llm.model ? 1 : 0,
    },
    {
      value: "recommended",
      label: t("models.filter.recommended"),
      icon: "sparkles",
      count: suggestions.filter((model) => llmMeta.get(model)?.recommended).length,
    },
    {
      value: "german",
      label: t("models.filter.german"),
      icon: "globe",
      count: suggestions.filter((model) => llmMeta.get(model)?.german).length,
    },
  ];
  const voiceLanguages = Array.from(
    new Set(
      voices
        .map((voice) => voice.language)
        .filter((language): language is string => Boolean(language)),
    ),
  ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const voiceKindLabels: Record<VoiceKind, string> = {
    female: t("models.voiceKind.female"),
    male: t("models.voiceKind.male"),
    character: t("models.voiceKind.character"),
    novelty: t("models.voiceKind.novelty"),
    robotic: t("models.voiceKind.robotic"),
    neutral: t("models.voiceKind.neutral"),
  };
  const voiceKinds: VoiceKind[] = [
    "female",
    "male",
    "character",
    "novelty",
    "robotic",
    "neutral",
  ];
  const ttsFilterOptions: DropdownOption[] = [
    {
      value: "all",
      label: t("models.filter.all"),
      icon: "layers",
      count: voices.length,
    },
    ...voiceKinds
      .map((kind) => ({
        value: `kind:${kind}`,
        label: voiceKindLabels[kind],
        emoji: voiceKindEmoji[kind],
        count: voices.filter((voice) => voiceKind(voice.name) === kind).length,
      }))
      .filter((option) => option.count > 0),
    ...voiceLanguages.map((language) => ({
      value: language,
      label: language.toUpperCase(),
      icon: "globe" as const,
      emoji: languageFlag(language),
      count: voices.filter((voice) => voice.language === language).length,
    })),
  ];
  const ttsGroupOptions: DropdownOption[] = [
    { value: "none", label: t("models.group.none"), icon: "layers" },
    { value: "language", label: t("models.group.language"), icon: "globe" },
    { value: "kind", label: t("models.group.kind"), icon: "chip" },
  ];

  const asrIsMultilingual = (model: string) => {
    const info = asrMeta.get(model);
    return info ? info.multilingual : !model.endsWith(".en");
  };
  const asrMatches = (model: string) =>
    matchesQuery(
      sttQuery,
      model,
      asrMeta.get(model)?.label,
      asrMeta.get(model)?.engine,
      asrMeta.get(model)?.languages,
      asrMeta.get(model)?.description,
    );
  const llmMatches = (model: string) => {
    const info = llmMeta.get(model);
    return matchesQuery(
      llmQuery,
      model,
      info?.family,
      info?.description,
      info?.license,
      info?.german_note,
      ...(info?.capabilities ?? []),
    );
  };
  const visibleAsrModels = sortItems(
    asrChoices.filter((model) => {
      if (!asrMatches(model)) return false;
      if (sttFilter === "multilingual") return asrIsMultilingual(model);
      if (sttFilter === "english") return !asrIsMultilingual(model);
      if (sttFilter === "active") return model === activeAsr;
      return true;
    }),
    sttSort,
    (model) => asrMeta.get(model)?.label ?? model,
    (model) => model === activeAsr,
  );
  const visibleInstalled = sortItems(
    installed.filter((model) => {
      if (!llmMatches(model)) return false;
      if (llmFilter === "active") return model === models?.llm.model;
      return true;
    }),
    llmSort,
    (model) => model,
    (model) => model === models?.llm.model,
    undefined,
    (model) => Boolean(llmMeta.get(model)?.recommended),
  );
  const visibleSuggestions = sortItems(
    suggestions.filter((model) => {
      if (!llmMatches(model)) return false;
      if (llmFilter === "recommended") return Boolean(llmMeta.get(model)?.recommended);
      if (llmFilter === "german") return Boolean(llmMeta.get(model)?.german);
      return true;
    }),
    llmSort,
    (model) => model,
    () => false,
    undefined,
    (model) => Boolean(llmMeta.get(model)?.recommended),
  );
  const showInstalled = !["suggested", "recommended", "german"].includes(llmFilter);
  const showSuggested =
    !["installed", "active"].includes(llmFilter);
  const kindFilter = ttsFilter.startsWith("kind:")
    ? (ttsFilter.slice("kind:".length) as VoiceKind)
    : null;
  const visibleVoices = sortItems(
    voices.filter((voice) => {
      if (!matchesQuery(ttsQuery, voice.name, voice.language)) return false;
      if (kindFilter) return voiceKind(voice.name) === kindFilter;
      if (ttsFilter !== "all" && voice.language !== ttsFilter) return false;
      return true;
    }),
    ttsSort,
    (voice) => voice.name,
    () => false,
    (voice) => voice.language ?? "",
  );
  const voiceGroups: {
    key: string;
    label: string | null;
    emoji: string;
    voices: VoiceInfo[];
  }[] =
    ttsGroup === "language"
      ? Array.from(
          visibleVoices.reduce((groups, voice) => {
            const key = voice.language ?? "";
            const bucket = groups.get(key);
            if (bucket) bucket.push(voice);
            else groups.set(key, [voice]);
            return groups;
          }, new Map<string, VoiceInfo[]>()),
        )
          .sort(([a], [b]) => {
            if (!a && b) return 1;
            if (a && !b) return -1;
            return a.localeCompare(b, undefined, { sensitivity: "base" });
          })
          .map(([language, groupVoices]) => ({
            key: language || "default",
            label: language || t("runtime.voiceDefault"),
            emoji: languageFlag(language),
            voices: groupVoices,
          }))
      : ttsGroup === "kind"
        ? voiceKinds
            .map((kind) => ({
              key: kind,
              label: voiceKindLabels[kind],
              emoji: voiceKindEmoji[kind],
              voices: visibleVoices.filter(
                (voice) => voiceKind(voice.name) === kind,
              ),
            }))
            .filter((group) => group.voices.length > 0)
        : [{ key: "all", label: null, emoji: "", voices: visibleVoices }];
  const sttFiltered = Boolean(sttQuery.trim()) || sttFilter !== "all";
  const ttsFiltered = Boolean(ttsQuery.trim()) || ttsFilter !== "all";

  return (
    <div className="page models-page">
      <nav
        className="accuracy-tabs model-tabs"
        role="tablist"
        aria-label={t("models.tabs.label")}
      >
        <Link
          role="tab"
          to="/models/overview"
          aria-selected={activeTab === "overview"}
          className={`accuracy-tab${activeTab === "overview" ? " is-active" : ""}`}
        >
          {t("models.tabs.overview")}
        </Link>
        <Link
          role="tab"
          to="/models/stt"
          aria-selected={activeTab === "stt"}
          className={`accuracy-tab${activeTab === "stt" ? " is-active" : ""}`}
        >
          {t("models.tabs.stt")}
          <span className="accuracy-tab-count">{models ? asrChoices.length : 0}</span>
        </Link>
        <Link
          role="tab"
          to="/models/reasoning"
          aria-selected={activeTab === "llm"}
          className={`accuracy-tab${activeTab === "llm" ? " is-active" : ""}`}
        >
          {t("models.tabs.reasoning")}
          <span className="accuracy-tab-count">
            {models ? llmCatalog.length || installed.length + suggestions.length : 0}
          </span>
        </Link>
        <Link
          role="tab"
          to="/models/tts"
          aria-selected={activeTab === "tts"}
          className={`accuracy-tab${activeTab === "tts" ? " is-active" : ""}`}
        >
          {t("models.tabs.tts")}
          <span className="accuracy-tab-count">{models ? voices.length : 0}</span>
        </Link>
        <Link
          role="tab"
          to="/models/support"
          aria-selected={activeTab === "support"}
          className={`accuracy-tab${activeTab === "support" ? " is-active" : ""}`}
        >
          {t("models.tabs.support")}
          <span className="accuracy-tab-count">{models ? supporting.length : 0}</span>
        </Link>
      </nav>

      {activeTab === "overview" ? (
        <header className="page-head">
          <div>
            <span className="eyebrow">{t("models.eyebrow")}</span>
            <h1>{t("models.title")}</h1>
            <p className="lede">{t("models.lede")}</p>
          </div>
          <div className="page-actions">
            <button
              type="button"
              className="button ghost"
              onClick={() => void load()}
              disabled={loading}
            >
              <Icon name="sparkles" />
              {t("models.refresh")}
            </button>
          </div>
        </header>
      ) : null}

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("sessions.coreDown.title")}</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      {models === null ? (
        error ? null : (
          <div className="panel">
            <div className="panel-body model-loading">{t("models.loading")}</div>
          </div>
        )
      ) : (
        <>
          {activeTab === "overview" ? (
            <div className="model-stats">
              <div className="model-stat">
                <strong>{models.asr_models.length}</strong>
                <span>{t("models.stat.stt")}</span>
              </div>
              <div className="model-stat">
                <strong>{installed.length}</strong>
                <span>{t("models.stat.llm")}</span>
              </div>
              <div className="model-stat">
                <strong>{voices.length}</strong>
                <span>{t("models.stat.voices")}</span>
              </div>
            </div>
          ) : null}

          {activeTab === "stt" || activeTab === "llm" || activeTab === "tts" ? (
          <div className="model-groups">
            {activeTab === "stt" ? (
            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.stt.title")}</h2>
                  <p>{t("models.stt.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.stt")} engine={models.asr} />
              </header>
              <div className="panel-body">
                <div className="model-preference">
                  <Dropdown
                    label={t("models.expectedLanguage")}
                    menuTitle={t("models.expectedLanguage")}
                    prefix={t("models.expectedLanguage")}
                    value={expectedLanguage ?? "auto"}
                    options={expectedLanguageOptions}
                    onChange={changeExpectedLanguage}
                    triggerIcon="globe"
                    searchable={expectedLanguageOptions.length > 10}
                  />
                  <p className="model-preference-hint">
                    {t("models.expectedLanguageHint")}
                  </p>
                </div>
                <ModelToolbar
                  query={sttQuery}
                  onQuery={setSttQuery}
                  sort={sttSort}
                  onSort={setSttSort}
                  sortOptions={sortOptions}
                  filter={sttFilter}
                  onFilter={setSttFilter}
                  filterOptions={sttFilterOptions}
                />
                <div className="model-scroll">
                  {visibleAsrModels.length ? (
                    <ul className="model-list">
                      {visibleAsrModels.map((model) => {
                        const active = models.asr.model === model;
                        const info = asrMeta.get(model);
                        const engine =
                          info && info.engine !== "faster-whisper"
                            ? info.engine
                            : model === SHERPA_MODEL
                              ? "sherpa-onnx"
                              : undefined;
                        const engineAvailable = info
                          ? info.installed
                          : engine
                            ? (models.asr.available?.includes(engine) ?? false)
                            : true;
                        const hint = info
                          ? `${info.label} · ${info.languages} · ${info.license}`
                          : model === SHERPA_MODEL
                            ? t("models.sherpaMultilingual")
                            : !asrIsMultilingual(model)
                              ? t("models.englishOnly")
                              : t("models.multilingual");
                        return (
                          <li
                            key={model}
                            className={`model-row${active ? " is-active" : ""}`}
                          >
                            <div className="model-row-main">
                              <code>{model}</code>
                              <span className="model-row-hint">{hint}</span>
                              {info?.description ? (
                                <span className="model-row-desc">{info.description}</span>
                              ) : null}
                            </div>
                            <span className="model-tags">
                              {active ? (
                                <span className="badge badge-live">{t("models.active")}</span>
                              ) : null}
                              {info?.tags.includes("recommended") ? (
                                <span className="badge badge-accent">
                                  {t("models.recommended")}
                                </span>
                              ) : null}
                              {!engineAvailable ? (
                                <span className="badge badge-muted">
                                  {engine === "apple-speech"
                                    ? t("models.appleUnavailable")
                                    : t("models.sherpaNotInstalled")}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                className="button ghost tiny"
                                data-testid={`preview-asr-${model}`}
                                onClick={() => setPreview({ kind: "asr", model, engine })}
                              >
                                <Icon name="play" />
                                {t("models.preview")}
                              </button>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="model-empty">
                      {sttFiltered ? t("models.noMatches") : t("models.none")}
                    </p>
                  )}
                </div>

                <div className="model-subhead">
                  <span className="subhead">{t("models.languages")}</span>
                  <span className="model-count">{models.asr_languages.length}</span>
                </div>
                <div className="model-chips">
                  {models.asr_languages.map((language) => (
                    <span className="model-chip" key={language ?? "auto"}>
                      {language ? language.toUpperCase() : t("common.auto")}
                    </span>
                  ))}
                </div>
              </div>
            </section>
            ) : null}

            {activeTab === "llm" ? (
            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.llm.title")}</h2>
                  <p>{t("models.llm.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.llm")} engine={models.llm} />
              </header>
              <div className="panel-body">
                <ModelToolbar
                  query={llmQuery}
                  onQuery={setLlmQuery}
                  sort={llmSort}
                  onSort={setLlmSort}
                  sortOptions={sortOptions}
                  filter={llmFilter}
                  onFilter={setLlmFilter}
                  filterOptions={llmFilterOptions}
                />
                {pull ? (
                  <div className="model-pull-status" role="status">
                    <div className="model-pull-head">
                      <code>{pull.model}</code>
                      <span className="muted small">
                        {pull.total > 0
                          ? `${pull.status} · ${formatBytes(pull.completed, lang)} / ${formatBytes(pull.total, lang)}`
                          : pull.status}
                      </span>
                    </div>
                    <div
                      className={`model-pull-bar${pullPercent === null ? " is-indeterminate" : ""}`}
                    >
                      <span
                        style={pullPercent === null ? undefined : { width: `${pullPercent}%` }}
                      />
                    </div>
                  </div>
                ) : null}
                {pullError ? (
                  <div className="banner banner-error model-pull-error">
                    <Icon name="alert" />
                    <div>
                      <strong>{t("models.pull.failed")}</strong>
                      <span>{pullError}</span>
                    </div>
                  </div>
                ) : null}

                <div className="model-scroll">
                  {showInstalled ? (
                    <>
                      <div className="model-subhead">
                        <span className="subhead">{t("models.installed")}</span>
                        <span className="model-count">{visibleInstalled.length}</span>
                      </div>
                      {visibleInstalled.length ? (
                        <ul className="model-list">
                          {visibleInstalled.map((model) => {
                            const active = models.llm.model === model;
                            const info = llmMeta.get(model);
                            return (
                              <li
                                key={model}
                                className={`model-row${active ? " is-active" : ""}`}
                              >
                                <div className="model-row-main">
                                  <code>{model}</code>
                                  {info ? (
                                    <>
                                      <span className="model-row-hint">
                                        {info.family} · {info.params_b}B · {info.context_k}K
                                        {" ctx · "}
                                        {formatBytes(info.disk_bytes, lang)} · {info.license}
                                      </span>
                                      <span className="model-row-desc">{info.description}</span>
                                    </>
                                  ) : null}
                                </div>
                                <span className="model-tags">
                                  {active ? (
                                    <span className="badge badge-live">
                                      {t("models.active")}
                                    </span>
                                  ) : (
                                    <span className="badge badge-muted">
                                      {t("models.installed")}
                                    </span>
                                  )}
                                  {info?.recommended ? (
                                    <span className="badge badge-accent">
                                      {t("models.recommended")}
                                    </span>
                                  ) : null}
                                  {info?.german ? (
                                    <span className="badge badge-muted" title={info.german_note}>
                                      {t("models.german")}
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="button ghost tiny"
                                    data-testid={`preview-llm-${model}`}
                                    onClick={() => setPreview({ kind: "llm", model })}
                                  >
                                    <Icon name="sparkles" />
                                    {t("models.preview")}
                                  </button>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="model-empty">
                          {installed.length === 0 && !llmQuery.trim()
                            ? t("models.llm.noneInstalled")
                            : t("models.noMatches")}
                        </p>
                      )}
                    </>
                  ) : null}

                  {showSuggested ? (
                    <>
                      <div className="model-subhead">
                        <span className="subhead">{t("models.suggested")}</span>
                        <span className="model-count">{visibleSuggestions.length}</span>
                      </div>
                      {visibleSuggestions.length ? (
                        <ul className="model-list">
                          {visibleSuggestions.map((model) => {
                            const info = llmMeta.get(model);
                            const capabilities = info?.capabilities ?? [];
                            return (
                              <li key={model} className="model-row">
                                <div className="model-row-main">
                                  <code>{model}</code>
                                  {info ? (
                                    <>
                                      <span className="model-row-hint">
                                        {info.family} · {info.params_b}B · {info.context_k}K
                                        {" ctx · "}
                                        {formatBytes(info.disk_bytes, lang)} · {info.license}
                                      </span>
                                      <span className="model-row-desc">{info.description}</span>
                                      <span className="model-capabilities">
                                        {capabilities.map((capability) => (
                                          <span key={capability} className="model-chip">
                                            {capabilityLabel(capability)}
                                          </span>
                                        ))}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="model-row-hint">
                                      {t("models.llm.notInstalled")}
                                    </span>
                                  )}
                                </div>
                                <span className="model-tags">
                                  {info?.recommended ? (
                                    <span className="badge badge-accent">
                                      {t("models.recommended")}
                                    </span>
                                  ) : null}
                                  {info?.legacy ? (
                                    <span className="badge badge-muted">
                                      {t("models.legacy")}
                                    </span>
                                  ) : null}
                                  {info?.german ? (
                                    <span className="badge badge-muted" title={info.german_note}>
                                      {t("models.german")}
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="button ghost tiny"
                                    onClick={() => void startPull(model)}
                                    disabled={pulling}
                                  >
                                    <Icon name="download" />
                                    {t("models.install")}
                                  </button>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="model-empty">
                          {suggestions.length === 0 && !llmQuery.trim()
                            ? t("models.none")
                            : t("models.noMatches")}
                        </p>
                      )}
                    </>
                  ) : null}
                </div>

                <form
                  className="model-pull-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void startPull(pullInput);
                  }}
                >
                  <input
                    value={pullInput}
                    onChange={(event) => setPullInput(event.target.value)}
                    placeholder={t("models.pull.placeholder")}
                    aria-label={t("models.pull.custom")}
                    pattern="[A-Za-z0-9][A-Za-z0-9._:/+-]{0,63}"
                    maxLength={64}
                    spellCheck={false}
                    disabled={pulling}
                  />
                  <button
                    type="submit"
                    className="button ghost tiny"
                    disabled={pulling || !pullInput.trim()}
                  >
                    <Icon name="download" />
                    {t("models.pull.custom")}
                  </button>
                </form>
              </div>
            </section>
            ) : null}

            {activeTab === "tts" ? (
            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.tts.title")}</h2>
                  <p>{t("models.tts.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.tts")} engine={models.tts} />
              </header>
              <div className="panel-body">
                <ModelToolbar
                  query={ttsQuery}
                  onQuery={setTtsQuery}
                  sort={ttsSort}
                  onSort={setTtsSort}
                  sortOptions={voiceSortOptions}
                  filter={ttsFilter}
                  onFilter={setTtsFilter}
                  filterOptions={ttsFilterOptions}
                  group={{
                    value: ttsGroup,
                    onChange: (value) => setTtsGroup(value as GroupMode),
                    options: ttsGroupOptions,
                  }}
                />
                <div className="model-scroll">
                  <div className="model-subhead">
                    <span className="subhead">{t("models.voices")}</span>
                    <span className="model-count">{visibleVoices.length}</span>
                  </div>
                  {visibleVoices.length ? (
                    <ul className="model-list">
                      {voiceGroups.map((group) => (
                        <Fragment key={group.key}>
                          {group.label ? (
                            <li
                              className="model-list-group"
                              role="presentation"
                            >
                              <span className="model-list-group-label">
                                {group.emoji ? (
                                  <span
                                    className="model-list-group-emoji"
                                    aria-hidden="true"
                                  >
                                    {group.emoji}
                                  </span>
                                ) : null}
                                {group.label}
                              </span>
                              <span className="model-list-group-count">
                                {group.voices.length}
                              </span>
                            </li>
                          ) : null}
                          {group.voices.map((voice) => (
                            <li key={voice.name} className="model-row">
                              <div className="model-row-main">
                                <code>{voice.name}</code>
                              </div>
                              <span className="model-tags">
                                {ttsGroup === "language" ? null : (
                                  <span className="badge badge-muted">
                                    {languageFlag(voice.language) ? (
                                      <span
                                        className="model-flag"
                                        aria-hidden="true"
                                      >
                                        {languageFlag(voice.language)}
                                      </span>
                                    ) : null}
                                    {voice.language ?? t("runtime.voiceDefault")}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className="button ghost tiny"
                                  data-testid={`preview-tts-${voice.name}`}
                                  onClick={() =>
                                    setPreview({
                                      kind: "tts",
                                      model: voice.name,
                                      voice: voice.name,
                                      language: voice.language,
                                    })
                                  }
                                >
                                  <Icon name="volume" />
                                  {t("models.preview")}
                                </button>
                              </span>
                            </li>
                          ))}
                        </Fragment>
                      ))}
                    </ul>
                  ) : (
                    <p className="model-empty">
                      {voices.length === 0 && !ttsFiltered
                        ? t("models.tts.empty")
                        : t("models.noMatches")}
                    </p>
                  )}
                </div>

                <div className="model-subhead">
                  <span className="subhead">{t("models.tts.engines")}</span>
                  <span className="model-count">{models.tts_engines.length}</span>
                </div>
                <div className="model-chips">
                  {models.tts_engines.map((engine) => (
                    <span className="model-chip" key={engine}>
                      {engine}
                    </span>
                  ))}
                </div>
              </div>
            </section>
            ) : null}
          </div>
          ) : null}

          {activeTab === "support" && supportingCategories.length ? (
            <section className="panel model-supporting">
              <header className="panel-head">
                <div>
                  <h2>{t("models.supporting.title")}</h2>
                  <p>{t("models.supporting.subtitle")}</p>
                </div>
                <span className="badge badge-muted">
                  {supportFiltered
                    ? `${visibleSupporting.length} / ${supporting.length}`
                    : supporting.length}{" "}
                  {t("models.supporting.models")}
                </span>
              </header>
              <div className="panel-body model-supporting-body">
                <div className="model-toolbar">
                  <input
                    type="search"
                    value={supportQuery}
                    onChange={(event) => setSupportQuery(event.target.value)}
                    placeholder={t("models.supporting.searchPlaceholder")}
                    aria-label={t("models.supporting.search")}
                    spellCheck={false}
                  />
                  <Dropdown
                    label={t("models.sort")}
                    menuTitle={t("models.sort.by")}
                    value={supportSort}
                    options={supportSortOptions}
                    onChange={(value) =>
                      setSupportSort(
                        value as "category" | "name" | "name-desc" | "recommended",
                      )
                    }
                    triggerIcon="sort"
                  />
                  <Dropdown
                    label={t("models.filter")}
                    menuTitle={t("models.filter.by")}
                    value={supportFilter}
                    options={supportFilterOptions}
                    onChange={(value) =>
                      setSupportFilter(
                        value as "all" | "recommended" | "german" | "pullable" | "installed",
                      )
                    }
                    triggerIcon="filter"
                    align="end"
                    searchable
                  />
                  <div className="model-toolbar-group">
                    <Dropdown
                      label={t("models.groupBy")}
                      menuTitle={t("models.groupBy")}
                      prefix={t("models.groupBy")}
                      value={supportGroup}
                      options={supportGroupOptions}
                      onChange={(value) =>
                        setSupportGroup(value as "category" | "status" | "none")
                      }
                      triggerIcon="layers"
                    />
                  </div>
                </div>
                <div className="model-subhead">
                  <span className="subhead">{t("models.supporting.models")}</span>
                  <span className="model-count">{visibleSupporting.length}</span>
                </div>
                {visibleSupporting.length ? (
                  <div className="model-supporting-grid">
                    {supportGroups.map((group) => (
                      <div className="model-supporting-group" key={group.key}>
                        {supportGroup !== "none" ? (
                          <div className="model-subhead">
                            <span className="subhead">{group.label}</span>
                            <span className="model-count">{group.entries.length}</span>
                          </div>
                        ) : null}
                        <ul className="model-list">
                          {group.entries.map((entry) => (
                            <li className="model-row" key={entry.id}>
                              <div className="model-row-main">
                                <code>{entry.name}</code>
                                <span className="model-row-hint">
                                  {entry.provider} · {entry.license}
                                  {entry.size ? ` · ${entry.size}` : ""}
                                  {entry.context ? ` · ${entry.context}` : ""}
                                </span>
                                <span className="model-row-desc">{entry.description}</span>
                                {entry.german_note ? (
                                  <span className="model-row-hint">{entry.german_note}</span>
                                ) : null}
                              </div>
                              <span className="model-tags">
                                {entry.recommended ? (
                                  <span className="badge badge-accent">
                                    {t("models.recommended")}
                                  </span>
                                ) : null}
                                {entry.german ? (
                                  <span className="badge badge-muted">
                                    {t("models.german")}
                                  </span>
                                ) : null}
                                {entry.installed ? (
                                  <span className="badge badge-live">
                                    {t("models.installed")}
                                  </span>
                                ) : entry.installable && entry.tag ? (
                                  <button
                                    type="button"
                                    className="button ghost tiny"
                                    onClick={() => void startPull(entry.tag!)}
                                    disabled={pulling}
                                  >
                                    <Icon name="download" />
                                    {t("models.install")}
                                  </button>
                                ) : (
                                  <span className="badge badge-muted">
                                    {t("models.supporting.candidate")}
                                  </span>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="model-empty">{t("models.noMatches")}</p>
                )}
              </div>
            </section>
          ) : null}

          {models.notes.length ? (
            <div className="banner banner-info">
              <Icon name="wave" />
              <div>
                <strong>{t("runtime.engineNotes")}</strong>
                <span>{models.notes.join(" · ")}</span>
              </div>
            </div>
          ) : null}
        </>
      )}

      {preview ? (
        <ModelPreview
          target={preview}
          asrModel={previewAsrModel}
          language={expectedLanguage}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
