import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { App } from "./App";
import { AccuracyPage } from "./pages/AccuracyPage";
import { I18nProvider } from "./lib/i18n";
import { FlowPage } from "./pages/FlowPage";
import { ModelsPage } from "./pages/ModelsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { ResourcesPage } from "./pages/ResourcesPage";
import { SessionPage } from "./pages/SessionPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SettingsPage } from "./pages/SettingsPage";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<App />}>
            <Route index element={<SessionsPage />} />
            <Route path="profiles" element={<ProfilesPage />} />
            <Route path="models" element={<ModelsPage />} />
            <Route path="accuracy" element={<AccuracyPage />} />
            <Route path="resources" element={<ResourcesPage />} />
            <Route path="sessions/:sessionId" element={<SessionPage />} />
            <Route path="flow" element={<FlowPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </I18nProvider>
  </StrictMode>,
);
