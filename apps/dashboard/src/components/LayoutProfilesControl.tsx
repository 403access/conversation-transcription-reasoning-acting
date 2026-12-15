import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { LayoutProfile } from "../lib/preferences";
import { useI18n } from "../lib/i18n";
import { Icon } from "./Icon";

type MenuPosition = { left: number; top: number; width: number };
type ModalState =
  | { type: "create" }
  | { type: "rename"; profile: LayoutProfile }
  | { type: "delete"; profile: LayoutProfile }
  | null;

const MENU_GAP = 8;
const VIEWPORT_PADDING = 10;
const MENU_WIDTH = 320;

export function LayoutProfilesControl({
  profiles,
  activeProfileId,
  onSelect,
  onReset,
  onCreate,
  onRename,
  onDelete,
  onOverwrite,
}: {
  profiles: LayoutProfile[];
  activeProfileId: string | null;
  onSelect: (id: string) => void;
  onReset: () => void;
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onOverwrite: (id: string) => void;
}) {
  const { t } = useI18n();
  const menuId = useId();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [profileName, setProfileName] = useState("");
  const hasProfiles = profiles.length > 0;
  const activeProfile =
    profiles.find((profile) => profile.id === activeProfileId) ?? null;

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(
      Math.max(rect.width, MENU_WIDTH),
      window.innerWidth - VIEWPORT_PADDING * 2,
    );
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
    const preferredLeft = rect.right - width;
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_PADDING, preferredLeft),
        window.innerWidth - width - VIEWPORT_PADDING,
      ),
      top,
      width,
    });
  }, []);

  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(
        Math.max(rect.width, MENU_WIDTH),
        window.innerWidth - VIEWPORT_PADDING * 2,
      );
      setPosition({
        left: Math.min(
          Math.max(VIEWPORT_PADDING, rect.right - width),
          window.innerWidth - width - VIEWPORT_PADDING,
        ),
        top: rect.bottom + MENU_GAP,
        width,
      });
    }
    setOpen(true);
  };

  const openCreateModal = () => {
    closeMenu();
    setProfileName("");
    setModal({ type: "create" });
  };

  const openRenameModal = (profile: LayoutProfile) => {
    closeMenu();
    setProfileName(profile.name);
    setModal({ type: "rename", profile });
  };

  const openDeleteModal = (profile: LayoutProfile) => {
    closeMenu();
    setProfileName("");
    setModal({ type: "delete", profile });
  };

  const closeModal = () => {
    setModal(null);
    setProfileName("");
  };

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
  }, [open, positionMenu, profiles.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    };
    const onViewportChange = () => positionMenu();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [closeMenu, open, positionMenu]);

  useEffect(() => {
    if (!modal) return;
    if (modal.type !== "delete") inputRef.current?.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal]);

  const trimmedName = profileName.trim();
  const renameConflict =
    modal?.type === "rename" &&
    trimmedName.length > 0 &&
    profiles.some(
      (profile) =>
        profile.id !== modal.profile.id &&
        profile.name.toLowerCase() === trimmedName.toLowerCase(),
    );
  const createOverwrites =
    modal?.type === "create" &&
    trimmedName.length > 0 &&
    profiles.some(
      (profile) => profile.name.toLowerCase() === trimmedName.toLowerCase(),
    );
  const canSubmitName = trimmedName.length > 0 && !renameConflict;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmitName) return;
    if (modal?.type === "rename") {
      onRename(modal.profile.id, trimmedName);
      closeModal();
    } else if (modal?.type === "create") {
      onCreate(trimmedName);
      closeModal();
    }
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!hasProfiles) return;
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) closeMenu();
      else openMenu();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu();
    }
  };

  const modalNode = modal
    ? createPortal(
        <>
          <button
            type="button"
            className="session-details-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={closeModal}
          />
          <div
            className="layout-profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-testid="layout-profile-modal"
          >
            <span className="eyebrow">{t("layoutProfiles.eyebrow")}</span>
            {modal.type === "delete" ? (
              <>
                <h2 id={titleId}>{t("layoutProfiles.deleteTitle")}</h2>
                <p>
                  {t("layoutProfiles.deleteHint", { name: modal.profile.name })}
                </p>
                <div className="layout-profile-modal-actions">
                  <button
                    type="button"
                    className="button ghost tiny"
                    onClick={closeModal}
                  >
                    {t("layoutProfiles.cancel")}
                  </button>
                  <button
                    type="button"
                    className="button danger tiny"
                    onClick={() => {
                      onDelete(modal.profile.id);
                      closeModal();
                    }}
                    data-testid="layout-profile-delete-confirm"
                  >
                    {t("layoutProfiles.deleteConfirm")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id={titleId}>
                  {modal.type === "rename"
                    ? t("layoutProfiles.renameTitle")
                    : t("layoutProfiles.saveTitle")}
                </h2>
                <p>
                  {modal.type === "rename"
                    ? t("layoutProfiles.renameHint")
                    : t("layoutProfiles.saveHint")}
                </p>
                <form onSubmit={submit}>
                  <label className="layout-profile-field">
                    <span>{t("layoutProfiles.name")}</span>
                    <input
                      ref={inputRef}
                      value={profileName}
                      onChange={(event) => setProfileName(event.target.value)}
                      placeholder={t("layoutProfiles.namePlaceholder")}
                      maxLength={60}
                      spellCheck={false}
                      data-testid="layout-profile-name"
                    />
                  </label>
                  {renameConflict ? (
                    <p className="layout-profile-note is-error" role="alert">
                      {t("layoutProfiles.nameConflict")}
                    </p>
                  ) : null}
                  {createOverwrites ? (
                    <p className="layout-profile-note">
                      {t("layoutProfiles.overwriteHint")}
                    </p>
                  ) : null}
                  <div className="layout-profile-modal-actions">
                    <button
                      type="button"
                      className="button ghost tiny"
                      onClick={closeModal}
                    >
                      {t("layoutProfiles.cancel")}
                    </button>
                    <button
                      type="submit"
                      className="button primary tiny"
                      disabled={!canSubmitName}
                      data-testid="layout-profile-submit"
                    >
                      {modal.type === "rename"
                        ? t("layoutProfiles.renameConfirm")
                        : t("layoutProfiles.saveConfirm")}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </>,
        document.body,
      )
    : null;

  if (!hasProfiles) {
    return (
      <>
        <div className="layout-profile-empty-actions">
          <button
            type="button"
            className="button ghost layout-profile-action"
            onClick={onReset}
            data-testid="layout-profile-default"
          >
            <Icon name="back" size={14} />
            {t("layoutProfiles.default")}
          </button>
          <button
            type="button"
            className="button ghost layout-profile-trigger"
            onClick={openCreateModal}
            data-testid="layout-profile-trigger"
          >
            <Icon name="plus" size={14} />
            {t("layoutProfiles.save")}
          </button>
        </div>
        {modalNode}
      </>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown-trigger layout-profile-trigger${open ? " is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("layoutProfiles.triggerLabel")}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        data-testid="layout-profile-trigger"
      >
        <Icon name="layers" size={13} className="dropdown-trigger-icon" />
        <span className="dropdown-value">
          {activeProfile?.name ?? t("layoutProfiles.default")}
        </span>
        <Icon name="chevron" size={14} className="dropdown-chevron" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className="dropdown-menu layout-profile-menu"
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                width: position?.width ?? MENU_WIDTH,
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeMenu(true);
                }
              }}
            >
              <span className="dropdown-menu-title">
                {t("layoutProfiles.menuTitle")}
              </span>
              <div
                className="dropdown-options"
                role="listbox"
                aria-label={t("layoutProfiles.triggerLabel")}
                style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={activeProfileId === null}
                  className={`dropdown-option${
                    activeProfileId === null ? " is-selected" : ""
                  }`}
                  onClick={() => {
                    onReset();
                    closeMenu(true);
                  }}
                  data-testid="layout-profile-reset"
                >
                  <span className="dropdown-option-icon">
                    <Icon name="back" size={14} />
                  </span>
                  <span className="dropdown-option-body">
                    <span className="dropdown-option-label">
                      {t("layoutProfiles.default")}
                    </span>
                  </span>
                  <span className="dropdown-option-check">
                    {activeProfileId === null ? (
                      <Icon name="check" size={14} />
                    ) : null}
                  </span>
                </button>
                {profiles.map((profile) => {
                  const selected = profile.id === activeProfileId;
                  return (
                    <div
                      key={profile.id}
                      className={`layout-profile-row${selected ? " is-selected" : ""}`}
                      data-testid={`layout-profile-row-${profile.id}`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`dropdown-option${selected ? " is-selected" : ""}`}
                        onClick={() => {
                          onSelect(profile.id);
                          closeMenu(true);
                        }}
                      >
                        <span className="dropdown-option-icon">
                          <Icon name="layers" size={14} />
                        </span>
                        <span className="dropdown-option-body">
                          <span className="dropdown-option-label">
                            {profile.name}
                          </span>
                        </span>
                        <span className="dropdown-option-check">
                          {selected ? <Icon name="check" size={14} /> : null}
                        </span>
                      </button>
                      <div className="layout-profile-row-actions">
                        <button
                          type="button"
                          className="layout-profile-row-action"
                          title={t("layoutProfiles.overwriteProfile", {
                            name: profile.name,
                          })}
                          aria-label={t("layoutProfiles.overwriteProfile", {
                            name: profile.name,
                          })}
                          onClick={() => {
                            onOverwrite(profile.id);
                            closeMenu(true);
                          }}
                          data-testid={`layout-profile-overwrite-${profile.id}`}
                        >
                          <Icon name="save" size={13} />
                        </button>
                        <button
                          type="button"
                          className="layout-profile-row-action"
                          title={t("layoutProfiles.renameProfile", {
                            name: profile.name,
                          })}
                          aria-label={t("layoutProfiles.renameProfile", {
                            name: profile.name,
                          })}
                          onClick={() => openRenameModal(profile)}
                          data-testid={`layout-profile-rename-${profile.id}`}
                        >
                          <Icon name="edit" size={13} />
                        </button>
                        <button
                          type="button"
                          className="layout-profile-row-action is-danger"
                          title={t("layoutProfiles.deleteProfile", {
                            name: profile.name,
                          })}
                          aria-label={t("layoutProfiles.deleteProfile", {
                            name: profile.name,
                          })}
                          onClick={() => openDeleteModal(profile)}
                          data-testid={`layout-profile-delete-${profile.id}`}
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="dropdown-footer">
                <button
                  type="button"
                  className="dropdown-reset"
                  onClick={openCreateModal}
                  data-testid="layout-profile-save-new"
                >
                  {t("layoutProfiles.saveNew")}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
      {modalNode}
    </>
  );
}
