import type { ReactNode } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { Icon } from "./components/Icon";
import { links } from "./lib/format";
import { useI18n } from "./lib/i18n";

function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-text">
            <strong>CTRA</strong>
            <em>{t("brand.tagline")}</em>
          </span>
        </Link>

        <nav className="nav">
          <NavLink to="/" end>
            <Icon name="wave" />
            {t("nav.sessions")}
          </NavLink>
          <NavLink to="/flow">
            <Icon name="flow" />
            {t("nav.flow")}
          </NavLink>
          <NavLink to="/profiles">
            <Icon name="layers" />
            {t("nav.profiles")}
          </NavLink>
          <NavLink to="/models">
            <Icon name="chip" />
            {t("nav.models")}
          </NavLink>
          <NavLink to="/resources">
            <Icon name="range" />
            {t("nav.resources")}
          </NavLink>
          <NavLink to="/settings">
            <Icon name="settings" />
            {t("nav.runtime")}
          </NavLink>
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-note">
          <p>{t("sidebar.note")}</p>
          <span>{t("sidebar.flow")}</span>
        </div>

        <div className="sidebar-links">
          <a href={links.docs} target="_blank" rel="noreferrer">
            <Icon name="book" size={15} /> {t("nav.docs")}
          </a>
          <a href={links.repo} target="_blank" rel="noreferrer">
            <Icon name="github" size={15} /> {t("nav.github")}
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
      <main className="main">{children}</main>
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
