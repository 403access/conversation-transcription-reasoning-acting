import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export type MultiDropdownOption = {
  value: string;
  label: string;
  description?: string;
  icon?: IconName;
  preview?: ReactNode;
  disabled?: boolean;
};

type MenuPosition = {
  left: number;
  top: number;
  width: number;
};

const VIEWPORT_PADDING = 10;
const MENU_GAP = 8;
const MIN_MENU_WIDTH = 280;
const OPTION_COLUMN_WIDTH = 264;
const COLUMN_GAP = 8;
const MENU_PADDING = 12;

function megaColumns(optionCount: number, viewportWidth: number): number {
  if (optionCount <= 1) return 1;
  const available = viewportWidth - VIEWPORT_PADDING * 2;
  const threeWidth = OPTION_COLUMN_WIDTH * 3 + COLUMN_GAP * 2 + MENU_PADDING;
  const twoWidth = OPTION_COLUMN_WIDTH * 2 + COLUMN_GAP + MENU_PADDING;
  if (viewportWidth >= 1120 && available >= threeWidth) return 3;
  if (viewportWidth >= 760 && available >= twoWidth) return 2;
  return 1;
}

/**
 * Checkbox-style dropdown that keeps its menu open while several options are
 * toggled. The menu is portalled so it is not clipped by page panels and flips
 * above the trigger when there is not enough room below.
 */
export function MultiDropdown({
  label,
  menuTitle,
  prefix,
  values,
  options,
  onChange,
  triggerIcon,
  summary,
  showAllLabel,
  onShowAll,
  minSelected = 0,
  align = "start",
}: {
  label: string;
  menuTitle?: string;
  prefix?: string;
  values: string[];
  options: MultiDropdownOption[];
  onChange: (values: string[]) => void;
  triggerIcon?: IconName;
  summary: string;
  showAllLabel?: string;
  onShowAll?: () => void;
  minSelected?: number;
  align?: "start" | "end";
}) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [columns, setColumns] = useState(1);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const isDisabled = useCallback(
    (option: MultiDropdownOption) =>
      Boolean(
        option.disabled ||
          (values.includes(option.value) && values.length <= minSelected),
      ),
    [minSelected, values],
  );

  const enabledValues = options
    .filter((option) => !option.disabled)
    .map((option) => option.value);
  const allSelected = enabledValues.every((value) => values.includes(value));

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const menuWidthFor = useCallback(
    (triggerWidth: number, cols: number) => {
      const preferred =
        cols > 1
          ? cols * OPTION_COLUMN_WIDTH + (cols - 1) * COLUMN_GAP + MENU_PADDING
          : Math.max(triggerWidth, MIN_MENU_WIDTH);
      return Math.min(preferred, window.innerWidth - VIEWPORT_PADDING * 2);
    },
    [],
  );

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const cols = megaColumns(options.length, window.innerWidth);
    setColumns(cols);
    const width = menuWidthFor(rect.width, cols);
    const menuRect = menu.getBoundingClientRect();
    const spaceBelow =
      window.innerHeight - rect.bottom - MENU_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PADDING;
    const opensUp = menuRect.height > spaceBelow && spaceAbove > spaceBelow;
    const preferredTop = opensUp
      ? rect.top - MENU_GAP - menuRect.height
      : rect.bottom + MENU_GAP;
    const maxTop = Math.max(
      VIEWPORT_PADDING,
      window.innerHeight - VIEWPORT_PADDING - menuRect.height,
    );
    const top = Math.min(Math.max(VIEWPORT_PADDING, preferredTop), maxTop);
    const preferredLeft = align === "end" ? rect.right - width : rect.left;
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      ),
      top,
      width,
    });
  }, [align, menuWidthFor, options.length]);

  const setInitialAnchor = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cols = megaColumns(options.length, window.innerWidth);
    setColumns(cols);
    const width = menuWidthFor(rect.width, cols);
    const preferredLeft = align === "end" ? rect.right - width : rect.left;
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      ),
      top: rect.bottom + MENU_GAP,
      width,
    });
  }, [align, menuWidthFor, options.length]);

  const focusEnabled = useCallback(
    (fromIndex: number, direction: 1 | -1 | "first" | "last") => {
      const enabled = options
        .map((option, index) => ({ option, index }))
        .filter(({ option }) => !isDisabled(option));
      if (!enabled.length) return;
      let position: number;
      if (direction === "first") position = 0;
      else if (direction === "last") position = enabled.length - 1;
      else {
        const current = enabled.findIndex((item) => item.index === fromIndex);
        if (current === -1) position = 0;
        else position = (current + direction + enabled.length) % enabled.length;
      }
      const target = enabled[position];
      optionRefs.current[target.index]?.focus();
      setActiveIndex(target.index);
    },
    [isDisabled, options],
  );

  const openMenu = useCallback(() => {
    setInitialAnchor();
    const preferred = options.findIndex(
      (option) => values.includes(option.value) && !isDisabled(option),
    );
    const firstEnabled = options.findIndex((option) => !isDisabled(option));
    setActiveIndex(preferred >= 0 ? preferred : Math.max(0, firstEnabled));
    setOpen(true);
  }, [isDisabled, options, setInitialAnchor, values]);

  const toggle = useCallback(() => {
    if (open) close();
    else openMenu();
  }, [close, open, openMenu]);

  const toggleOption = useCallback(
    (option: MultiDropdownOption) => {
      if (isDisabled(option)) return;
      if (values.includes(option.value)) {
        onChange(values.filter((value) => value !== option.value));
      } else {
        onChange([...values, option.value]);
      }
    },
    [isDisabled, onChange, values],
  );

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
  }, [open, positionMenu, columns]);

  useLayoutEffect(() => {
    if (!open) return;
    const selected = options.findIndex(
      (option) => values.includes(option.value) && !isDisabled(option),
    );
    const firstEnabled = options.findIndex((option) => !isDisabled(option));
    const target = selected >= 0 ? selected : firstEnabled;
    if (target >= 0) optionRefs.current[target]?.focus();
    // Only opening the menu should decide the initial focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusEnabled(activeIndex, 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusEnabled(activeIndex, -1);
        break;
      case "Home":
        event.preventDefault();
        focusEnabled(activeIndex, "first");
        break;
      case "End":
        event.preventDefault();
        focusEnabled(activeIndex, "last");
        break;
      case "Enter":
      case " ": {
        event.preventDefault();
        const option = options[activeIndex];
        if (option) toggleOption(option);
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
        onClick={toggle}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerIcon ? (
          <Icon name={triggerIcon} size={13} className="dropdown-trigger-icon" />
        ) : null}
        {prefix ? <span className="dropdown-prefix">{prefix}</span> : null}
        <span className="dropdown-value">{summary}</span>
        <Icon name="chevron" size={14} className="dropdown-chevron" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className={`dropdown-menu multi-dropdown-menu${
                columns > 1 ? " is-mega" : ""
              }`}
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                width: position?.width ?? MIN_MENU_WIDTH,
              }}
              onKeyDown={handleMenuKeyDown}
            >
              {menuTitle ? (
                <span className="dropdown-menu-title">{menuTitle}</span>
              ) : null}
              <div
                className="dropdown-options"
                role="listbox"
                aria-label={label}
                aria-multiselectable="true"
                style={{
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                }}
              >
                {options.map((option, index) => {
                  const selected = values.includes(option.value);
                  const disabled = isDisabled(option);
                  return (
                    <button
                      key={option.value}
                      ref={(element) => {
                        optionRefs.current[index] = element;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={disabled}
                      tabIndex={-1}
                      className={`dropdown-option multi-dropdown-option${
                        index === activeIndex ? " is-active" : ""
                      }${selected ? " is-selected" : ""}`}
                      onPointerMove={() => setActiveIndex(index)}
                      onClick={() => toggleOption(option)}
                    >
                      {option.preview ? (
                        <span className="multi-option-preview">{option.preview}</span>
                      ) : null}
                      <span className="multi-option-content">
                        {option.icon ? (
                          <span className="dropdown-option-icon">
                            <Icon name={option.icon} size={14} />
                          </span>
                        ) : null}
                        <span className="dropdown-option-body">
                          <span className="dropdown-option-label">{option.label}</span>
                          {option.description ? (
                            <span className="dropdown-option-description">
                              {option.description}
                            </span>
                          ) : null}
                        </span>
                        <span className="dropdown-check" aria-hidden="true">
                          {selected ? <Icon name="check" size={12} /> : null}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {onShowAll && showAllLabel ? (
                <div className="dropdown-footer">
                  <button
                    type="button"
                    className="dropdown-reset"
                    disabled={allSelected}
                    onClick={onShowAll}
                  >
                    {showAllLabel}
                  </button>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
