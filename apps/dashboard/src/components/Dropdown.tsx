import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export type DropdownOption = {
  value: string;
  label: string;
  description?: string;
  icon?: IconName;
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

/**
 * Styled listbox used for sort and filter controls. The menu is rendered in a
 * portal so it is never clipped by the scrollable panels, flips above the
 * trigger when there is no room below, and supports roving focus plus the
 * usual listbox keyboard shortcuts.
 */
export function Dropdown({
  label,
  menuTitle,
  value,
  options,
  onChange,
  triggerIcon,
  align = "start",
  disabled = false,
}: {
  label: string;
  menuTitle?: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  triggerIcon?: IconName;
  align?: "start" | "end";
  disabled?: boolean;
}) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [anchor, setAnchor] = useState<MenuPosition | null>(null);

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.max(rect.width, MIN_MENU_WIDTH);
      const preferredLeft =
        align === "end" ? rect.right - width : rect.left;
      const left = Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      );
      setAnchor({ left, top: rect.bottom + MENU_GAP, width });
      // Show the menu immediately at its likely position so focus can land on
      // an option; the layout effect below flips it above the trigger if the
      // measured menu would overflow the viewport.
      setPosition({ left, top: rect.bottom + MENU_GAP, width });
    }
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [align, selectedIndex]);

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

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu || !anchor) return;
    const rect = trigger.getBoundingClientRect();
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
      align === "end" ? rect.right - anchor.width : rect.left;
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - anchor.width - VIEWPORT_PADDING,
      ),
      top: Math.max(VIEWPORT_PADDING, top),
      width: anchor.width,
    });
  }, [align, anchor]);

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
  }, [open, positionMenu]);

  useLayoutEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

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
    if (!options.length) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % options.length);
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex(
          (index) => (index - 1 + options.length) % options.length,
        );
        break;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        event.preventDefault();
        setActiveIndex(options.length - 1);
        break;
      case "Enter":
      case " ": {
        event.preventDefault();
        const option = options[activeIndex];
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
        <span className="dropdown-value">{selected?.label ?? value}</span>
        <Icon name="chevron" size={14} className="dropdown-chevron" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className="dropdown-menu"
              role="listbox"
              aria-label={label}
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
              {options.map((option, index) => {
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
                    className={`dropdown-option${index === activeIndex ? " is-active" : ""}${isSelected ? " is-selected" : ""}`}
                    onPointerMove={() => setActiveIndex(index)}
                    onClick={() => choose(option)}
                  >
                    {option.icon ? (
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
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
