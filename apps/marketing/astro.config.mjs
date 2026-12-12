import { defineConfig } from "astro/config";

// SITE_BASE is set to "/<repo>/" when deploying to GitHub project Pages.
const base = process.env.SITE_BASE ?? "/";

export default defineConfig({
  site: process.env.SITE_URL ?? "https://403access.github.io",
  base,
  build: { format: "directory" },
  devToolbar: { enabled: false },
});
