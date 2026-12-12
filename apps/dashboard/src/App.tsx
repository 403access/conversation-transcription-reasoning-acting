import type { ReactNode } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { Icon } from "./components/Icon";
import { links } from "./lib/format";

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-text">
            <strong>CTRA</strong>
            <em>local voice loop</em>
          </span>
        </Link>

        <nav className="nav">
          <NavLink to="/" end>
            <Icon name="wave" />
            Sessions
          </NavLink>
          <NavLink to="/flow">
            <Icon name="flow" />
            Flow
          </NavLink>
          <NavLink to="/settings">
            <Icon name="settings" />
            Runtime
          </NavLink>
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-note">
          <p>Everything runs on this machine.</p>
          <span>audio → whisper → ollama → actions</span>
        </div>

        <div className="sidebar-links">
          <a href={links.docs} target="_blank" rel="noreferrer">
            <Icon name="book" size={15} /> Docs
          </a>
          <a href={links.repo} target="_blank" rel="noreferrer">
            <Icon name="github" size={15} /> GitHub
          </a>
        </div>
        <span className="version">v0.1.0 · MIT · local-first</span>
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
