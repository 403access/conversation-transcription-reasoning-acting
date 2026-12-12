import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  docs: [
    "intro",
    {
      type: "category",
      label: "Get started",
      collapsed: false,
      items: ["getting-started", "configuration"],
    },
    {
      type: "category",
      label: "Concepts",
      collapsed: false,
      items: ["architecture", "protocol", "testing"],
    },
    {
      type: "category",
      label: "Decisions",
      items: ["adr/0001-local-first", "adr/0002-single-websocket"],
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
