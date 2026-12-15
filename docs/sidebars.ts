import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  docs: [
    "intro",
    {
      type: "category",
      label: "Get started",
      collapsed: false,
      items: ["getting-started", "configuration", "docker", "german"],
    },
    {
      type: "category",
      label: "Concepts",
      collapsed: false,
      items: ["architecture", "protocol", "voice", "profiles", "testing", "performance", "model-options", "ensemble"],
    },
    {
      type: "category",
      label: "Decisions",
      items: ["adr/local-first", "adr/single-websocket"],
    },
    {
      type: "category",
      label: "Project",
      collapsed: false,
      items: ["roadmap", "contributing", "faq"],
    },
  ],
};

export default sidebars;
