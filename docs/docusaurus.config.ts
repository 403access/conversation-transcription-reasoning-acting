import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

const org = "403access";
const repo = "conversation-transcription-reasoning-acting";
const siteUrl = process.env.DOCUSAURUS_URL ?? `https://${org}.github.io`;
const baseUrl = process.env.DOCUSAURUS_BASE_URL ?? "/";
const marketingUrl = process.env.MARKETING_URL ?? `${siteUrl}/${repo}/`;
const githubUrl = `https://github.com/${org}/${repo}`;

const config: Config = {
  title: "CTRA",
  tagline: "Local conversation transcription, reasoning and acting.",
  favicon: "img/favicon.svg",
  url: siteUrl,
  baseUrl,
  organizationName: org,
  projectName: repo,
  trailingSlash: false,
  onBrokenLinks: "throw",
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },
  themes: ["@docusaurus/theme-mermaid"],
  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },
  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          routeBasePath: "/",
          editUrl: `${githubUrl}/edit/main/docs/`,
          showLastUpdateTime: true,
          breadcrumbs: false,
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],
  plugins: [
    [
      "@docusaurus/plugin-content-docs",
      {
        id: "roadmap",
        path: "../roadmap",
        routeBasePath: "roadmap",
        sidebarPath: "./sidebarsRoadmap.ts",
        editUrl: `${githubUrl}/edit/main/roadmap/`,
        showLastUpdateTime: true,
        breadcrumbs: false,
      },
    ],
  ],
  themeConfig: {
    image: "img/social-card.svg",
    colorMode: {
      defaultMode: "dark",
      disableSwitch: true,
      respectPrefersColorScheme: false,
    },
    navbar: {
      title: "CTRA",
      logo: {
        alt: "CTRA",
        src: "img/logo.svg",
      },
      items: [
        {
          to: "/",
          label: "Docs",
          position: "left",
          activeBaseRegex: "^/(?!roadmap)",
        },
        { to: "/roadmap", label: "Roadmap", position: "left" },
        { href: marketingUrl, label: "Homepage", position: "right" },
        { href: githubUrl, label: "GitHub", position: "right" },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Docs",
          items: [
            { label: "Introduction", to: "/" },
            { label: "Getting started", to: "/getting-started" },
            { label: "Architecture", to: "/architecture" },
            { label: "WebSocket protocol", to: "/protocol" },
          ],
        },
        {
          title: "Project",
          items: [
            { label: "Roadmap", to: "/roadmap" },
            { label: "Testing", to: "/testing" },
            { label: "Contributing", to: "/contributing" },
            { label: "FAQ", to: "/faq" },
          ],
        },
        {
          title: "Source",
          items: [
            { label: "GitHub", href: githubUrl },
            { label: "Issues", href: `${githubUrl}/issues` },
            { label: "Marketing site", href: marketingUrl },
            { label: "License (MIT)", href: `${githubUrl}/blob/main/LICENSE` },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} CTRA contributors. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.dracula,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "json", "python", "yaml"],
    },
    tableOfContents: {
      minHeadingLevel: 2,
      maxHeadingLevel: 3,
    },
    mermaid: {
      options: {
        themeVariables: {
          primaryColor: "#102a23",
          primaryTextColor: "#e9f4f0",
          primaryBorderColor: "#2a4a42",
          lineColor: "#5cf2b6",
          secondaryColor: "#0d1a1e",
          tertiaryColor: "#081014",
        },
      },
    },
  },
};

export default config;
