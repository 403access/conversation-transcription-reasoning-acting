import { useMemo, useState } from "react";

const CUSTOM_VALUE = "__custom__";

type ModelSelectProps = {
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  label: string;
  customLabel: string;
  customHint?: string;
};

/**
 * A native select for Ollama model tags with an explicit "custom" escape hatch:
 * operators get the same dropdown affordance as the other fields, but can still
 * enter a tag that is not installed or not in the catalog yet.
 */
export function ModelSelect({
  value,
  options,
  onChange,
  disabled = false,
  placeholder,
  label,
  customLabel,
  customHint,
}: ModelSelectProps) {
  const [custom, setCustom] = useState(false);

  const known = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const option of options) {
      if (option && !seen.has(option)) {
        seen.add(option);
        list.push(option);
      }
    }
    // Keep the current tag visible even when it is neither installed nor in
    // the catalog, e.g. after loading a preset or editing a custom profile.
    if (value && !seen.has(value)) list.push(value);
    return list;
  }, [options, value]);

  return (
    <>
      <select
        value={custom ? CUSTOM_VALUE : value}
        onChange={(event) => {
          if (event.target.value === CUSTOM_VALUE) {
            setCustom(true);
            return;
          }
          setCustom(false);
          onChange(event.target.value);
        }}
        disabled={disabled}
        aria-label={custom ? `${label} (${customLabel})` : label}
      >
        {known.map((model) => (
          <option key={model} value={model}>
            {model}
          </option>
        ))}
        <option value={CUSTOM_VALUE}>{customLabel}</option>
      </select>
      {custom ? (
        <>
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={label}
            autoFocus
          />
          {customHint ? <small className="muted">{customHint}</small> : null}
        </>
      ) : null}
    </>
  );
}
