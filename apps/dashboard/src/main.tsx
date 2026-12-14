import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
import { HomePage } from "./pages/HomePage";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<App />}>
            <Route index element={<HomePage />} />
            <Route path="sessions" element={<SessionsPage />} />
            <Route path="profiles" element={<ProfilesPage />} />
            <Route path="models" element={<Navigate to="/models/overview" replace />} />
            <Route path="models/overview" element={<ModelsPage />} />
            <Route path="models/stt" element={<ModelsPage />} />
            <Route path="models/reasoning" element={<ModelsPage />} />
            <Route path="models/tts" element={<ModelsPage />} />
            <Route path="models/support" element={<ModelsPage />} />
            <Route path="accuracy" element={<Navigate to="/accuracy/asr/overview" replace />} />
            <Route
              path="accuracy/asr"
              element={<Navigate to="/accuracy/asr/overview" replace />}
            />
            <Route path="accuracy/asr/:asrTab" element={<AccuracyPage />} />
            <Route
              path="accuracy/reasoning"
              element={<Navigate to="/accuracy/reasoning/models" replace />}
            />
            <Route path="accuracy/reasoning/:reasoningTab" element={<AccuracyPage />} />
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
