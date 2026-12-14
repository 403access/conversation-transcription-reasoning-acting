import { useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Icon } from "./components/Icon";
import { links } from "./lib/format";
import { useI18n } from "./lib/i18n";
import { getSidebarCollapsed, storeSidebarCollapsed } from "./lib/preferences";

function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => getSidebarCollapsed());

  const toggleLabel = collapsed ? t("sidebar.expand") : t("sidebar.collapse");

  function toggleSidebar() {
    setCollapsed((current) => {
      storeSidebarCollapsed(!current);
      return !current;
    });
  }

  return (
    <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}`}>
      <aside className="sidebar" id="app-sidebar">
        <div className="sidebar-head">
          <Link to="/" className="brand" aria-label="CTRA">
            <span className="brand-mark" aria-hidden="true">
              <span />
            </span>
            <span className="brand-text">
              <strong>CTRA</strong>
              <em>{t("brand.tagline")}</em>
            </span>
          </Link>
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls="app-sidebar"
            title={toggleLabel}
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>

        <nav className="nav">
          <NavLink to="/" end title={t("nav.home")}>
            <Icon name="sparkles" />
            <span className="nav-label">{t("nav.home")}</span>
          </NavLink>
          <NavLink to="/sessions" title={t("nav.sessions")}>
            <Icon name="wave" />
            <span className="nav-label">{t("nav.sessions")}</span>
          </NavLink>
          <NavLink to="/flow" title={t("nav.flow")}>
            <Icon name="flow" />
            <span className="nav-label">{t("nav.flow")}</span>
          </NavLink>
          <NavLink to="/profiles" title={t("nav.profiles")}>
            <Icon name="layers" />
            <span className="nav-label">{t("nav.profiles")}</span>
          </NavLink>
          <NavLink to="/models" title={t("nav.models")}>
            <Icon name="chip" />
            <span className="nav-label">{t("nav.models")}</span>
          </NavLink>
          <NavLink to="/accuracy" title={t("nav.accuracy")}>
            <Icon name="gauge" />
            <span className="nav-label">{t("nav.accuracy")}</span>
          </NavLink>
          <NavLink to="/resources" title={t("nav.resources")}>
            <Icon name="range" />
            <span className="nav-label">{t("nav.resources")}</span>
          </NavLink>
          <NavLink to="/settings" title={t("nav.runtime")}>
            <Icon name="settings" />
            <span className="nav-label">{t("nav.runtime")}</span>
          </NavLink>
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-note">
          <p>{t("sidebar.note")}</p>
          <span>{t("sidebar.flow")}</span>
        </div>

        <div className="sidebar-links">
          <a href={links.docs} target="_blank" rel="noreferrer" title={t("nav.docs")}>
            <Icon name="book" size={15} />
            <span className="nav-label">{t("nav.docs")}</span>
          </a>
          <a href={links.repo} target="_blank" rel="noreferrer" title={t("nav.github")}>
            <Icon name="github" size={15} />
            <span className="nav-label">{t("nav.github")}</span>
          </a>
        </div>

        <div className="lang-switch" role="group" aria-label={t("lang.switch")}>
          <button
            type="button"
            className={lang === "en" ? "active" : ""}
            onClick={() => setLang("en")}
            aria-pressed={lang === "en"}
            title={t("lang.en")}
          >
            EN
          </button>
          <button
            type="button"
            className={lang === "de" ? "active" : ""}
            onClick={() => setLang("de")}
            aria-pressed={lang === "de"}
            title={t("lang.de")}
          >
            DE
          </button>
        </div>

        <span className="version">{t("sidebar.version")}</span>
      </aside>
      <main
        className={`main${
          pathname.startsWith("/sessions/") ? " main-session" : ""
        }`}
      >
        {children}
      </main>
    </div>
  );
}

export function App() {
  return (
    <Shell>
      <div className="route-outlet">
        <Outlet />
      </div>
    </Shell>
  );
}
