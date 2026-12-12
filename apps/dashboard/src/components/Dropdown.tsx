import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { useI18n } from "../lib/i18n";

export type DropdownOption = {
  value: string;
  label: string;
  description?: string;
  icon?: IconName;
  emoji?: string;
  count?: number;
  disabled?: boolean;
};

type MenuPosition = {
  left: number;
  top: number;
  width: number;
};

const VIEWPORT_PADDING = 10;
const MENU_GAP = 8;
const MIN_MENU_WIDTH = 220;
const COLUMN_WIDTH = 200;
const COLUMN_GAP = 6;
const MENU_PADDING = 12;
const ROWS_PER_COLUMN = 8;
const MAX_COLUMNS = 3;

function columnCount(optionCount: number, viewportWidth: number): number {
  if (optionCount <= ROWS_PER_COLUMN) return 1;
  let columns = Math.min(
    MAX_COLUMNS,
    Math.ceil(optionCount / ROWS_PER_COLUMN),
  );
  const available = viewportWidth - VIEWPORT_PADDING * 2;
  while (
    columns > 1 &&
    columns * COLUMN_WIDTH +
      (columns - 1) * COLUMN_GAP +
      MENU_PADDING >
      available
  ) {
    columns -= 1;
  }
  return columns;
}

function menuWidth(columns: number, triggerWidth: number): number {
  if (columns <= 1) return Math.max(triggerWidth, MIN_MENU_WIDTH);
  return (
    columns * COLUMN_WIDTH + (columns - 1) * COLUMN_GAP + MENU_PADDING
  );
}

/**
 * Styled listbox used for sort and filter controls. The menu is rendered in a
 * portal so it is never clipped by the scrollable panels, flips above the
 * trigger when there is no room below, and lays long option lists out in
 * several columns when the viewport allows it. Searchable menus filter as you
 * type and keep focus in the search field until an option is chosen.
 */
export function Dropdown({
  label,
  menuTitle,
  value,
  options,
  onChange,
  triggerIcon,
  prefix,
  align = "start",
  searchable = false,
  disabled = false,
}: {
  label: string;
  menuTitle?: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  triggerIcon?: IconName;
  prefix?: string;
  align?: "start" | "end";
  searchable?: boolean;
  disabled?: boolean;
}) {
  const menuId = useId();
  const searchId = useId();
  const { t } = useI18n();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [columns, setColumns] = useState(1);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [anchor, setAnchor] = useState<MenuPosition | null>(null);

  const showSearch = searchable || options.length > 10;
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      [option.label, option.description, option.value]
        .filter((entry): entry is string => Boolean(entry))
        .some((entry) => entry.toLowerCase().includes(needle)),
    );
  }, [options, query]);

  const boundedActive = Math.min(
    activeIndex,
    Math.max(0, filteredOptions.length - 1),
  );

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const recalcLayout = useCallback(() => {
    const cols = columnCount(options.length, window.innerWidth);
    setColumns(cols);
    return cols;
  }, [options.length]);

  const openMenu = useCallback(() => {
    const cols = recalcLayout();
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(
        menuWidth(cols, rect.width),
        window.innerWidth - VIEWPORT_PADDING * 2,
      );
      const preferredLeft =
        align === "end" ? rect.right - width : rect.left;
      const left = Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      );
      setAnchor({ left, top: rect.bottom + MENU_GAP, width });
      // Show the menu immediately at its likely position so focus can land on
      // the search field or an option; the layout effect below flips it above
      // the trigger if the measured menu would overflow the viewport.
      setPosition({ left, top: rect.bottom + MENU_GAP, width });
    }
    setQuery("");
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [align, recalcLayout, selectedIndex]);

  const toggle = useCallback(() => {
    if (disabled) return;
    if (open) close();
    else openMenu();
  }, [close, disabled, open, openMenu]);

  const choose = useCallback(
    (option: DropdownOption) => {
      if (option.disabled) return;
      onChange(option.value);
      close(true);
    },
    [close, onChange],
  );

  const focusOption = useCallback(
    (index: number) => {
      if (!filteredOptions.length) return;
      const bounded = Math.max(
        0,
        Math.min(index, filteredOptions.length - 1),
      );
      setActiveIndex(bounded);
      optionRefs.current[bounded]?.focus();
    },
    [filteredOptions.length],
  );

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const cols = columnCount(options.length, window.innerWidth);
    const width = Math.min(
      menuWidth(cols, rect.width),
      window.innerWidth - VIEWPORT_PADDING * 2,
    );
    const menuRect = menu.getBoundingClientRect();
    const spaceBelow =
      window.innerHeight - rect.bottom - MENU_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PADDING;
    const opensUp =
      menuRect.height > spaceBelow && spaceAbove > spaceBelow;
    const top = opensUp
      ? rect.top - MENU_GAP - menuRect.height
      : rect.bottom + MENU_GAP;
    const preferredLeft =
      align === "end" ? rect.right - width : rect.left;
    setColumns(cols);
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      ),
      top: Math.max(VIEWPORT_PADDING, top),
      width,
    });
  }, [align, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
  }, [open, positionMenu, query]);

  useLayoutEffect(() => {
    if (!open) return;
    if (showSearch) {
      searchRef.current?.focus();
      return;
    }
    const index = selectedIndex >= 0 ? selectedIndex : 0;
    optionRefs.current[index]?.focus();
    // Opening is what should move focus; later option changes must not steal
    // focus from the search input while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const handleViewportChange = () => positionMenu();
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [close, open, positionMenu]);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      toggle();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const count = filteredOptions.length;
    if (!count) {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
      return;
    }
    const current = Math.min(activeIndex, count - 1);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusOption(current + columns);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusOption(current - columns);
        break;
      case "ArrowLeft":
        if (columns > 1) {
          event.preventDefault();
          focusOption(current - 1);
        }
        break;
      case "ArrowRight":
        if (columns > 1) {
          event.preventDefault();
          focusOption(current + 1);
        }
        break;
      case "Home":
        event.preventDefault();
        focusOption(0);
        break;
      case "End":
        event.preventDefault();
        focusOption(count - 1);
        break;
      case "Enter":
      case " ": {
        event.preventDefault();
        const option = filteredOptions[current];
        if (option) choose(option);
        break;
      }
      case "Escape":
        event.preventDefault();
        close(true);
        break;
      case "Tab":
        close();
        break;
      default:
        break;
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(filteredOptions.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = filteredOptions[boundedActive] ?? filteredOptions[0];
      if (option) choose(option);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") {
      close();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown-trigger${open ? " is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={toggle}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerIcon ? (
          <Icon name={triggerIcon} size={13} className="dropdown-trigger-icon" />
        ) : null}
        {prefix ? <span className="dropdown-prefix">{prefix}</span> : null}
        {selected?.emoji ? (
          <span className="dropdown-value-emoji" aria-hidden="true">
            {selected.emoji}
          </span>
        ) : null}
        <span className="dropdown-value">{selected?.label ?? value}</span>
        <Icon name="chevron" size={14} className="dropdown-chevron" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className="dropdown-menu"
              style={{
                left: position?.left ?? anchor?.left ?? 0,
                top: position?.top ?? anchor?.top ?? 0,
                width: position?.width ?? anchor?.width ?? MIN_MENU_WIDTH,
              }}
              onKeyDown={handleMenuKeyDown}
            >
              {menuTitle ? (
                <span className="dropdown-menu-title">{menuTitle}</span>
              ) : null}
              {showSearch ? (
                <div className="dropdown-search">
                  <Icon name="search" size={13} />
                  <input
                    ref={searchRef}
                    id={searchId}
                    type="search"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={t("models.dropdown.search")}
                    aria-label={t("models.dropdown.search")}
                    spellCheck={false}
                  />
                  {query ? (
                    <button
                      type="button"
                      className="dropdown-search-clear"
                      aria-label={t("models.dropdown.clear")}
                      onClick={() => {
                        setQuery("");
                        setActiveIndex(0);
                        searchRef.current?.focus();
                      }}
                    >
                      <Icon name="close" size={11} />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {filteredOptions.length ? (
                <div
                  className="dropdown-options"
                  role="listbox"
                  aria-label={label}
                  style={{
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  }}
                >
                  {filteredOptions.map((option, index) => {
                    const isSelected = option.value === value;
                    return (
                      <button
                        key={option.value}
                        ref={(element) => {
                          optionRefs.current[index] = element;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={option.disabled}
                        tabIndex={-1}
                        className={`dropdown-option${index === boundedActive ? " is-active" : ""}${isSelected ? " is-selected" : ""}`}
                        onPointerMove={() => setActiveIndex(index)}
                        onClick={() => choose(option)}
                      >
                        {option.emoji ? (
                          <span
                            className="dropdown-option-emoji"
                            aria-hidden="true"
                          >
                            {option.emoji}
                          </span>
                        ) : option.icon ? (
                          <span className="dropdown-option-icon">
                            <Icon name={option.icon} size={14} />
                          </span>
                        ) : null}
                        <span className="dropdown-option-body">
                          <span className="dropdown-option-label">
                            {option.label}
                          </span>
                          {option.description ? (
                            <span className="dropdown-option-description">
                              {option.description}
                            </span>
                          ) : null}
                        </span>
                        {option.count !== undefined ? (
                          <span className="dropdown-option-count">
                            {option.count}
                          </span>
                        ) : null}
                        <span className="dropdown-option-check">
                          {isSelected ? <Icon name="check" size={14} /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="dropdown-empty">{t("models.dropdown.empty")}</p>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
