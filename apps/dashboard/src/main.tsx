import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { App } from "./App";
import { FlowPage } from "./pages/FlowPage";
import { SessionPage } from "./pages/SessionPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SettingsPage } from "./pages/SettingsPage";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<App />}>
          <Route index element={<SessionsPage />} />
          <Route path="sessions/:sessionId" element={<SessionPage />} />
          <Route path="flow" element={<FlowPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route
            path="*"
            element={
              <div className="page">
                <div className="panel empty-board">
                  <h2>Not found</h2>
                  <p>The page you asked for does not exist.</p>
                  <Link className="button primary" to="/">
                    Back to sessions
                  </Link>
                </div>
              </div>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
