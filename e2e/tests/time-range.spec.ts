import { expect, test } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

async function expectSplitterCenteredInGap(
  page: import("@playwright/test").Page,
  groupSelector: string,
  paneId: string,
) {
  const result = await page.evaluate(
    ({ groupSelector, paneId }) => {
      const group = document.querySelector(groupSelector);
      const pane = group?.querySelector(
        `:scope > .resizable-pane[data-pane-id="${paneId}"]`,
      );
      const next = pane?.nextElementSibling as HTMLElement | null;
      const splitter = pane?.querySelector(
        ":scope > .pane-splitter",
      ) as HTMLElement | null;
      if (!pane || !next || !splitter) return null;
      const paneRect = pane.getBoundingClientRect();
      const nextRect = next.getBoundingClientRect();
      const splitterRect = splitter.getBoundingClientRect();
      const isVertical = splitter.classList.contains("is-vertical");
      const seam = isVertical
        ? (paneRect.right + nextRect.left) / 2
        : (paneRect.bottom + nextRect.top) / 2;
      const center = isVertical
        ? splitterRect.left + splitterRect.width / 2
        : splitterRect.top + splitterRect.height / 2;
      const x = isVertical ? seam : splitterRect.left + splitterRect.width / 2;
      const y = isVertical ? splitterRect.top + splitterRect.height / 2 : seam;
      const hit = document.elementFromPoint(x, y);
      const paneStyle = getComputedStyle(pane);
      return {
        delta: Math.abs(center - seam),
        hitSplitter: Boolean(hit?.closest(".pane-splitter")),
        paneOverflow: paneStyle.overflow,
      };
    },
    { groupSelector, paneId },
  );
  expect(result).not.toBeNull();
  if (!result) return;
  expect(result.delta).toBeLessThan(0.75);
  expect(result.paneOverflow).toBe("visible");
  expect(result.hitSplitter).toBe(true);
}

test("time range trims the transcript and resets", async ({ page, request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "time range e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.getByTestId("time-range")).toBeVisible();
  const start = page.getByTestId("time-range-start");
  const end = page.getByTestId("time-range-end");
  await expect(start).toHaveAttribute("aria-valuenow", "0");
  await expect(end).toHaveAttribute("aria-valuenow", "60000");

  const reset = page.getByRole("button", { name: "Full session" });
  await expect(reset).toBeDisabled();

  await start.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(start).toHaveAttribute("aria-valuenow", "2500");

  await end.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuenow", "57500");

  await expect(page.getByTestId("transcript-range-badge")).toContainText("0:02–0:57");
  await expect(page.getByTestId("transcript-range-empty")).toBeVisible();
  await expect(reset).toBeEnabled();

  await reset.click();
  await expect(start).toHaveAttribute("aria-valuenow", "0");
  await expect(end).toHaveAttribute("aria-valuenow", "60000");
  await expect(page.getByTestId("transcript-range-badge")).toHaveCount(0);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live tab switches to horizontally stacked layout and back", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live layout e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.locator(".session-grid")).toBeVisible();
  await expect(page.getByTestId("live-layout-stacked")).toHaveCount(0);

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  const stacked = page.getByTestId("live-layout-stacked");
  await expect(stacked).toBeVisible();
  const panels = stacked.locator(":scope > *");
  await expect(panels).toHaveCount(7);
  await expect(page.locator(".session-grid")).toHaveCount(0);
  await expect(page.getByTestId("live-waveform")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );
  await expect(page.getByTestId("conversation-map")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );
  const conversationPanelBox = await page
    .locator(".conversation-panel")
    .boundingBox();
  const conversationMapBox = await page
    .getByTestId("conversation-map")
    .boundingBox();
  expect(conversationPanelBox).not.toBeNull();
  expect(conversationMapBox).not.toBeNull();
  if (conversationPanelBox && conversationMapBox) {
    expect(conversationMapBox.height).toBeGreaterThan(
      conversationPanelBox.height * 0.55,
    );
  }

  const stackedBox = await stacked.boundingBox();
  const stackedMetrics = await stacked.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(stackedMetrics.scrollWidth).toBeLessThanOrEqual(
    stackedMetrics.clientWidth + 1,
  );

  const readStackedWidths = () =>
    stacked.evaluate((element) =>
      Object.fromEntries(
        Array.from(element.querySelectorAll(":scope > .resizable-pane")).map(
          (pane) => [
            pane.getAttribute("data-pane-id") ?? "",
            pane.getBoundingClientRect().width,
          ],
        ),
      ),
    );
  const widthsBeforeTrailingResize = await readStackedWidths();
  const trailingSplitter = stacked.locator(
    '.resizable-pane[data-pane-id="processing"] > .pane-splitter.is-trailing',
  );
  await trailingSplitter.scrollIntoViewIfNeeded();
  const trailingBox = await trailingSplitter.boundingBox();
  expect(trailingBox).not.toBeNull();
  if (trailingBox) {
    await page.mouse.move(
      trailingBox.x + trailingBox.width / 2,
      trailingBox.y + trailingBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      trailingBox.x + trailingBox.width / 2 - 10,
      trailingBox.y + trailingBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
  }
  const widthsAfterTrailingResize = await readStackedWidths();
  expect(widthsAfterTrailingResize.processing).toBeLessThan(
    widthsBeforeTrailingResize.processing - 5,
  );
  for (const [id, width] of Object.entries(widthsBeforeTrailingResize)) {
    if (id === "processing") continue;
    expect(
      Math.abs(widthsAfterTrailingResize[id] - width),
    ).toBeLessThan(1.5);
  }

  const first = await panels.nth(0).boundingBox();
  const second = await panels.nth(1).boundingBox();
  expect(stackedBox).not.toBeNull();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (stackedBox && first && second) {
    expect(second.x).toBeGreaterThan(first.x);
    expect(Math.abs(second.y - first.y)).toBeLessThan(4);
    expect(first.height).toBeGreaterThan(stackedBox.height - 12);
    expect(Math.abs(second.height - first.height)).toBeLessThan(2);
    const splitterRects = await stacked.evaluate((root) => {
      const panes = Array.from(root.querySelectorAll(":scope > .resizable-pane"));
      const firstPane = panes[0]?.getBoundingClientRect();
      const secondPane = panes[1]?.getBoundingClientRect();
      const splitter = panes[0]
        ?.querySelector(":scope > .pane-splitter")
        ?.getBoundingClientRect();
      if (!firstPane || !secondPane || !splitter) return null;
      return {
        firstRight: firstPane.right,
        secondLeft: secondPane.left,
        splitterCenter: splitter.left + splitter.width / 2,
      };
    });
    expect(splitterRects).not.toBeNull();
    if (splitterRects) {
      const gapCenter =
        (splitterRects.firstRight + splitterRects.secondLeft) / 2;
      expect(
        Math.abs(splitterRects.splitterCenter - gapCenter),
      ).toBeLessThan(0.5);
    }
  }

  await page.getByRole("button", { name: "Live layout" }).click();
  await page.getByRole("option", { name: /Default layout/ }).click();
  await expect(page.getByTestId("live-layout-stacked")).toHaveCount(0);
  await expect(page.locator(".session-grid")).toBeVisible();

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live area dropdown toggles visible panels", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live areas e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await page.getByRole("button", { name: "Visible areas" }).click();
  const areaMenu = page.locator(".multi-dropdown-menu");
  await expect(areaMenu).toHaveClass(/is-mega/);
  await expect(areaMenu.locator(".multi-option-preview")).toHaveCount(7);
  await expect(areaMenu.locator(".area-preview")).toHaveCount(7);
  const wideColumns = await areaMenu
    .locator(".dropdown-options")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(wideColumns).toBeGreaterThan(1);
  await expect(page.getByRole("option")).toHaveCount(7);
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 700, height: 800 });
  await page.getByRole("button", { name: "Visible areas" }).click();
  const narrowMenu = page.locator(".multi-dropdown-menu");
  await expect(narrowMenu).not.toHaveClass(/is-mega/);
  const narrowColumns = await narrowMenu
    .locator(".dropdown-options")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(narrowColumns).toBe(1);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole("button", { name: "Visible areas" }).click();
  await page
    .getByRole("option", { name: /Conversation map/ })
    .click();
  await expect(
    page.getByRole("option", { name: /Conversation map/ }),
  ).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Escape");
  await expect(page.locator(".conversation-panel")).toHaveCount(0);
  await expect(page.locator(".meter-panel")).toBeVisible();
  await expect(page.getByRole("button", { name: "Visible areas" })).toContainText(
    "6 of 7 shown",
  );

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  await expect(page.getByTestId("live-layout-stacked").locator(":scope > *")).toHaveCount(6);

  await page.getByRole("button", { name: "Visible areas" }).click();
  await page.getByRole("button", { name: "Show all areas" }).click();
  await expect(page.getByRole("option")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("live-layout-stacked").locator(":scope > *")).toHaveCount(7);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live layout style removes gaps and uses rectangular borders", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live style e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  const panel = page.locator(".range-panel");
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((element) => getComputedStyle(element).borderRadius)).not.toBe("0px");

  await page.getByRole("button", { name: "Layout style" }).click();
  await page.getByRole("option", { name: /Rectangular joined/ }).click();

  await expect(page.locator(".live-tabpanel")).toHaveClass(/live-style-flat/);
  expect(
    await page.locator(".live-tabpanel").evaluate((element) => getComputedStyle(element).rowGap),
  ).toBe("0px");
  expect(
    await panel.evaluate((element) => getComputedStyle(element).borderRadius),
  ).toBe("0px");
  expect(
    await page.locator(".meter-canvas-wrap").evaluate((element) => getComputedStyle(element).borderRadius),
  ).toBe("0px");

  const verticalPanels = page.locator(
    ".live-layout-default > .resizable-pane > .panel",
  );
  const meterBox = await verticalPanels.nth(0).boundingBox();
  const rangeBox = await verticalPanels.nth(1).boundingBox();
  expect(meterBox).not.toBeNull();
  expect(rangeBox).not.toBeNull();
  if (meterBox && rangeBox) {
    expect(meterBox.y + meterBox.height - rangeBox.y).toBeCloseTo(1, 0);
  }

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  expect(
    await page.getByTestId("live-layout-stacked").evaluate((element) => getComputedStyle(element).columnGap),
  ).toBe("0px");

  const stackedPanels = page.getByTestId("live-layout-stacked").locator(":scope > *");
  const firstBox = await stackedPanels.nth(0).boundingBox();
  const secondBox = await stackedPanels.nth(1).boundingBox();
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();
  if (firstBox && secondBox) {
    expect(firstBox.x + firstBox.width - secondBox.x).toBeCloseTo(1, 0);
  }

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("session details button opens sidebar with session info", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "session details e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sessions/${session.id}`);
  expect(
    await page.locator(".main").evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.paddingLeft, style.paddingRight].join("|");
    }),
  ).toBe("0px|0px");

  const titleBox = await page.locator(".session-title").boundingBox();
  const headingBox = await page.locator(".session-title h1").boundingBox();
  const detailsButton = page.getByTestId("session-details-button");
  const buttonBox = await detailsButton.boundingBox();
  const tabsBox = await page.locator(".session-tabs").boundingBox();
  const voiceBox = await page.getByTestId("voice-toggle").boundingBox();
  const controlsBox = await page.locator(".session-controls").boundingBox();

  expect(titleBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(buttonBox).not.toBeNull();
  expect(tabsBox).not.toBeNull();
  expect(voiceBox).not.toBeNull();
  expect(controlsBox).not.toBeNull();
  if (titleBox && headingBox && buttonBox) {
    expect(titleBox.x).toBeGreaterThan(236);
    expect(
      Math.abs(titleBox.x + titleBox.width - (buttonBox.x + buttonBox.width)),
    ).toBeLessThan(2);
    expect(buttonBox.x).toBeGreaterThan(headingBox.x + 200);
  }
  if (tabsBox && titleBox && voiceBox && controlsBox) {
    expect(Math.abs(tabsBox.x - titleBox.x)).toBeLessThan(2);
    expect(voiceBox.x).toBeGreaterThan(tabsBox.x + tabsBox.width);
  }
  await expect(
    page.locator('.session-controls a[href*="/export"]'),
  ).toHaveCount(0);

  await detailsButton.click();
  await expect(detailsButton).toHaveAttribute("aria-expanded", "true");
  const sidebar = page.getByTestId("session-details-sidebar");
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toContainText(session.id);
  await expect(sidebar).toContainText("connected");
  await expect(sidebar).toContainText("STT");
  await expect(sidebar).toContainText("balanced");
  await expect(sidebar.locator(".processing-detail-group")).toHaveCount(3);
  const exportLink = sidebar.getByRole("link", { name: "Export" });
  await expect(exportLink).toBeVisible();
  await expect(exportLink).toHaveAttribute("href", /\/api\/sessions\/.*\/export$/);
  await expect(exportLink).toHaveAttribute("download");

  await sidebar.getByRole("button", { name: "Close session details" }).click();
  await expect(sidebar).toHaveCount(0);
  await expect(detailsButton).toHaveAttribute("aria-expanded", "false");

  await detailsButton.click();
  await expect(sidebar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sidebar).toHaveCount(0);

  await page.setViewportSize({ width: 900, height: 900 });
  await expect(detailsButton).toBeVisible();
  await detailsButton.click();
  await expect(sidebar).toBeVisible();
  await page.keyboard.press("Escape");

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("merge timeline toggle combines meter, time range and conversation map", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "merged timeline e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.locator(".range-panel .panel-head p")).toBeHidden();
  expect(
    await page.locator(".conversation-body").evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join("|");
    }),
  ).toBe("0px|0px|0px|0px");
  await expect(page.getByTestId("merge-timeline-toggle")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await page.getByTestId("merge-timeline-toggle").click();
  await expect(page.getByTestId("merge-timeline-toggle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const merged = page.locator(".merged-timeline-panel");
  await expect(merged).toBeVisible();
  expect(
    await merged.evaluate((element) => getComputedStyle(element).minWidth),
  ).toBe("200px");
  expect(
    await merged.locator(".merged-timeline-body").evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.paddingTop,
        style.paddingRight,
        style.paddingBottom,
        style.paddingLeft,
      ].join("|");
    }),
  ).toBe("0px|0px|0px|0px");
  await expect(merged.locator(".merged-meter")).toBeVisible();
  await expect(merged.getByTestId("live-waveform")).toBeVisible();
  await expect(merged.getByTestId("conversation-map")).toBeVisible();
  await expect(merged.getByTestId("conversation-map")).toHaveAttribute(
    "data-orientation",
    "horizontal",
  );
  await expect(page.locator(".meter-panel")).toHaveCount(0);
  await expect(page.locator(".range-panel")).toHaveCount(0);
  await expect(page.locator(".conversation-panel")).toHaveCount(0);

  const mergedRangePane = merged.locator(
    '.merged-timeline-panes > .resizable-pane[data-pane-id="merged-range"]',
  );
  const mergedSplitter = merged.locator(
    '.merged-timeline-panes > .resizable-pane[data-pane-id="merged-conversation"] > .pane-splitter',
  );
  await mergedSplitter.scrollIntoViewIfNeeded();
  const rangeBefore = await mergedRangePane.boundingBox();
  const trackBefore = await merged.locator(".time-range-track").boundingBox();
  const splitterBefore = await mergedSplitter.boundingBox();
  expect(rangeBefore).not.toBeNull();
  expect(trackBefore).not.toBeNull();
  expect(splitterBefore).not.toBeNull();
  if (rangeBefore && trackBefore && splitterBefore) {
    await page.mouse.move(
      splitterBefore.x + splitterBefore.width / 2,
      splitterBefore.y + splitterBefore.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      splitterBefore.x + splitterBefore.width / 2,
      splitterBefore.y + splitterBefore.height / 2 - 40,
      { steps: 4 },
    );
    await page.mouse.up();
    const rangeAfter = await mergedRangePane.boundingBox();
    const trackAfter = await merged.locator(".time-range-track").boundingBox();
    expect(rangeAfter).not.toBeNull();
    expect(trackAfter).not.toBeNull();
    if (rangeAfter && trackAfter) {
      expect(rangeAfter.height).toBeGreaterThan(rangeBefore.height + 25);
      expect(trackAfter.height).toBeGreaterThan(trackBefore.height + 20);
    }
  }

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  await expect(merged.getByTestId("conversation-map")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );
  await expect(merged.getByTestId("live-waveform")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );
  await expect(
    page.getByTestId("live-layout-stacked").locator(":scope > *"),
  ).toHaveCount(5);
  const mergedBox = await merged.boundingBox();
  const transcriptBox = await page.locator(".transcript-panel").boundingBox();
  expect(mergedBox).not.toBeNull();
  expect(transcriptBox).not.toBeNull();
  if (mergedBox && transcriptBox) {
    expect(mergedBox.width).toBeGreaterThan(transcriptBox.width * 1.5);
  }
  const outerMergedSplitter = page.locator(
    '.live-layout-stacked > .resizable-pane[data-pane-id="merged"] > .pane-splitter',
  );
  await outerMergedSplitter.scrollIntoViewIfNeeded();
  const outerSplitterBox = await outerMergedSplitter.boundingBox();
  expect(outerSplitterBox).not.toBeNull();
  if (outerSplitterBox) {
    await page.mouse.move(
      outerSplitterBox.x + outerSplitterBox.width / 2,
      outerSplitterBox.y + outerSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      outerSplitterBox.x + outerSplitterBox.width / 2 - 650,
      outerSplitterBox.y + outerSplitterBox.height / 2,
      { steps: 5 },
    );
    await page.mouse.up();
    const shrunkMerged = await merged.boundingBox();
    const shrunkRange = await merged
      .locator('.merged-timeline-panes > .resizable-pane[data-pane-id="merged-range"]')
      .boundingBox();
    expect(shrunkMerged).not.toBeNull();
    expect(shrunkRange).not.toBeNull();
    if (shrunkMerged && shrunkRange) {
      expect(shrunkMerged.width).toBeGreaterThanOrEqual(198);
      expect(shrunkMerged.width).toBeLessThan(240);
      expect(shrunkRange.width).toBeGreaterThan(40);
      expect(shrunkRange.x + shrunkRange.width).toBeLessThanOrEqual(
        shrunkMerged.x + shrunkMerged.width + 1,
      );
    }
  }

  await page.getByTestId("merge-timeline-toggle").click();
  await expect(page.locator(".merged-timeline-panel")).toHaveCount(0);
  await expect(page.locator(".meter-panel")).toBeVisible();
  await expect(page.locator(".range-panel")).toBeVisible();
  await expect(page.locator(".conversation-panel")).toBeVisible();

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live area splitters resize panes in default and stacked layouts", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live splitters e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sessions/${session.id}`);

  const gridPanes = page.locator(".session-grid > .resizable-pane");
  await expect(gridPanes).toHaveCount(3);
  await gridPanes.nth(0).scrollIntoViewIfNeeded();
  const beforeLeft = await gridPanes.nth(0).boundingBox();
  const beforeRight = await gridPanes.nth(1).boundingBox();
  const gridSplitter = page.locator(
    '.session-grid > .resizable-pane[data-pane-id="transcript"] > .pane-splitter',
  );
  await gridSplitter.scrollIntoViewIfNeeded();
  const gridSplitterBox = await gridSplitter.boundingBox();
  expect(beforeLeft).not.toBeNull();
  expect(beforeRight).not.toBeNull();
  expect(gridSplitterBox).not.toBeNull();
  if (beforeLeft && beforeRight && gridSplitterBox) {
    await page.mouse.move(
      gridSplitterBox.x + gridSplitterBox.width / 2,
      gridSplitterBox.y + gridSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      gridSplitterBox.x + gridSplitterBox.width / 2 + 60,
      gridSplitterBox.y + gridSplitterBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
    const afterLeft = await gridPanes.nth(0).boundingBox();
    const afterRight = await gridPanes.nth(1).boundingBox();
      expect(afterLeft).not.toBeNull();
    expect(afterRight).not.toBeNull();
    if (afterLeft && afterRight) {
      expect(afterLeft.width).toBeGreaterThan(beforeLeft.width + 45);
      expect(afterRight.width).toBeLessThan(beforeRight.width - 45);
    }
  }


  await gridSplitter.scrollIntoViewIfNeeded();
  await expectSplitterCenteredInGap(page, ".session-grid", "transcript");

  const meterSplitter = page.locator(
    '.live-layout-default > .resizable-pane[data-pane-id="meter"] > .pane-splitter',
  );
  const meterPane = page.locator(
    '.live-layout-default > .resizable-pane[data-pane-id="meter"]',
  );
  await meterSplitter.scrollIntoViewIfNeeded();
  const beforeHeight = await meterPane.boundingBox();
  const meterSplitterBox = await meterSplitter.boundingBox();
  expect(beforeHeight).not.toBeNull();
  expect(meterSplitterBox).not.toBeNull();
  if (beforeHeight && meterSplitterBox) {
    await page.mouse.move(
      meterSplitterBox.x + meterSplitterBox.width / 2,
      meterSplitterBox.y + meterSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      meterSplitterBox.x + meterSplitterBox.width / 2,
      meterSplitterBox.y + meterSplitterBox.height / 2 + 35,
      { steps: 4 },
    );
    await page.mouse.up();
    const afterHeight = await meterPane.boundingBox();
    expect(afterHeight).not.toBeNull();
    if (afterHeight) {
      expect(afterHeight.height).toBeGreaterThan(beforeHeight.height + 20);
    }
  }

  await meterSplitter.scrollIntoViewIfNeeded();
  await expectSplitterCenteredInGap(page, ".live-layout-default", "meter");

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  const stackedMeter = page.locator(
    '.live-layout-stacked > .resizable-pane[data-pane-id="meter"]',
  );
  const stackedRange = page.locator(
    '.live-layout-stacked > .resizable-pane[data-pane-id="range"]',
  );
  const stackedSplitter = page.locator(
    '.live-layout-stacked > .resizable-pane[data-pane-id="meter"] > .pane-splitter',
  );
  await stackedSplitter.scrollIntoViewIfNeeded();
  const beforeStackedMeter = await stackedMeter.boundingBox();
  const beforeStackedRange = await stackedRange.boundingBox();
  const stackedSplitterBox = await stackedSplitter.boundingBox();
  expect(beforeStackedMeter).not.toBeNull();
  expect(beforeStackedRange).not.toBeNull();
  expect(stackedSplitterBox).not.toBeNull();
  if (beforeStackedMeter && beforeStackedRange && stackedSplitterBox) {
    await page.mouse.move(
      stackedSplitterBox.x + stackedSplitterBox.width / 2,
      stackedSplitterBox.y + stackedSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      stackedSplitterBox.x + stackedSplitterBox.width / 2 + 50,
      stackedSplitterBox.y + stackedSplitterBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
    const afterStackedMeter = await stackedMeter.boundingBox();
    const afterStackedRange = await stackedRange.boundingBox();
    expect(afterStackedMeter).not.toBeNull();
    expect(afterStackedRange).not.toBeNull();
    if (afterStackedMeter && afterStackedRange) {
      expect(afterStackedMeter.width).toBeGreaterThan(beforeStackedMeter.width + 35);
      expect(afterStackedRange.width).toBeLessThan(beforeStackedRange.width - 35);
    }
  }
  await stackedSplitter.scrollIntoViewIfNeeded();
  await expectSplitterCenteredInGap(
    page,
    ".live-layout-stacked",
    "meter",
  );

  await page.getByRole("button", { name: "Layout style" }).click();
  await page.getByRole("option", { name: /Rectangular joined/ }).click();
  await stackedSplitter.scrollIntoViewIfNeeded();
  await expectSplitterCenteredInGap(
    page,
    ".live-layout-stacked",
    "meter",
  );

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("processing log sits next to the right column and resizes independently", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "processing layout e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sessions/${session.id}`);

  const grid = page.locator(".session-grid");
  const rightPane = grid.locator(
    ':scope > .resizable-pane[data-pane-id="right"]',
  );
  const processingPane = grid.locator(
    ':scope > .resizable-pane[data-pane-id="processing"]',
  );
  await expect(processingPane).toBeVisible();
  await expect(rightPane.locator(".session-col")).toBeVisible();
  await expect(rightPane.locator(".processing-panel")).toHaveCount(0);
  await expect(processingPane.locator(".processing-panel")).toBeVisible();

  const measure = () =>
    page.evaluate(() => {
      const rect = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        };
      };
      const body = document.querySelector(
        '.session-grid > .resizable-pane[data-pane-id="processing"] .processing-body',
      );
      const bodyStyle = body ? getComputedStyle(body) : null;
      return {
        right: rect('.session-grid > .resizable-pane[data-pane-id="right"]'),
        processing: rect(
          '.session-grid > .resizable-pane[data-pane-id="processing"]',
        ),
        transcript: rect(
          '.session-grid > .resizable-pane[data-pane-id="transcript"]',
        ),
        bodyMaxHeight: bodyStyle?.maxHeight ?? null,
        bodyClientHeight: body ? body.clientHeight : 0,
      };
    });

  const before = await measure();
  expect(before.right).not.toBeNull();
  expect(before.processing).not.toBeNull();
  expect(before.transcript).not.toBeNull();
  if (before.right && before.processing && before.transcript) {
    expect(before.processing.x).toBeGreaterThan(
      before.right.x + before.right.width,
    );
    expect(Math.abs(before.processing.y - before.right.y)).toBeLessThan(2);
    expect(
      Math.abs(before.processing.height - before.right.height),
    ).toBeLessThan(3);
  }
  expect(before.bodyMaxHeight).toBe("none");
  expect(before.bodyClientHeight).toBeGreaterThan(250);

  const splitter = rightPane.locator(":scope > .pane-splitter");
  await splitter.scrollIntoViewIfNeeded();
  const splitterBox = await splitter.boundingBox();
  expect(splitterBox).not.toBeNull();
  const beforeDrag = await measure();
  if (splitterBox && beforeDrag.right && beforeDrag.processing && beforeDrag.transcript) {
    await page.mouse.move(
      splitterBox.x + splitterBox.width / 2,
      splitterBox.y + splitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      splitterBox.x + splitterBox.width / 2 - 70,
      splitterBox.y + splitterBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
    const after = await measure();
    expect(after.right).not.toBeNull();
    expect(after.processing).not.toBeNull();
    expect(after.transcript).not.toBeNull();
    if (after.right && after.processing && after.transcript) {
      expect(after.right.width).toBeLessThan(beforeDrag.right.width - 45);
      expect(after.processing.width).toBeGreaterThan(
        beforeDrag.processing.width + 45,
      );
      expect(
        Math.abs(after.transcript.width - beforeDrag.transcript.width),
      ).toBeLessThan(2);
    }
  }

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("processing log items open their details sidebar", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "processing details e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("transcript-item").first()).toBeVisible({
    timeout: 25_000,
  });
  await expect(
    page.locator('[data-testid="processing-item"][data-kind="reasoning"]').first(),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.locator('[data-testid="processing-item"][data-kind="action"]').first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Stop listening" }).click();

  const sidebar = page.getByTestId("processing-detail-sidebar");
  const asrItem = page
    .locator('[data-testid="processing-item"][data-kind="asr"]')
    .first();
  await expect(asrItem).toHaveAttribute("aria-haspopup", "dialog");
  await asrItem.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toContainText("Processing log");
  await expect(sidebar).toContainText("Transcript result");
  await expect(sidebar).toContainText("Audio start");
  await expect(sidebar).toContainText("Words");
  await expect(sidebar).toContainText("Event ID");
  const detailTable = sidebar.locator("table.processing-detail-table");
  await expect(detailTable).toBeVisible();
  await expect(detailTable.locator('th[scope="row"]').first()).toBeVisible();
  await expect(detailTable.locator(".processing-detail-group")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(sidebar).toHaveCount(0);

  const reasoningItem = page
    .locator('[data-testid="processing-item"][data-kind="reasoning"]')
    .first();
  await reasoningItem.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toContainText("Reasoning result");
  await expect(sidebar).toContainText("Model");
  await page.keyboard.press("Escape");

  const actionItem = page
    .locator('[data-testid="processing-item"][data-kind="action"]')
    .first();
  await actionItem.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toContainText("Payload");
  await expect(sidebar).toContainText("Result");
  await expect(sidebar).toContainText("Action type");
  const payloadSection = sidebar
    .locator(".processing-detail-section")
    .filter({ hasText: "Payload" })
    .first();
  await expect(payloadSection.locator(".payload-fields").first()).toBeVisible();
  const codeToggle = payloadSection.getByTestId("payload-toggle");
  await expect(codeToggle).toHaveAttribute("aria-pressed", "false");
  await codeToggle.click();
  await expect(codeToggle).toHaveAttribute("aria-pressed", "true");
  await expect(payloadSection.locator(".payload-json.is-raw")).toBeVisible();
  await expect(payloadSection.locator(".json-key").first()).toBeVisible();
  await expect(payloadSection.locator(".json-string").first()).toBeVisible();
  await expect(payloadSection.locator(".payload-fields")).toHaveCount(0);
  await codeToggle.click();
  await expect(payloadSection.locator(".payload-fields").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sidebar).toHaveCount(0);

  await page.getByTestId("action-item").first().click();
  const actionSidebar = page.getByTestId("action-detail-sidebar");
  await expect(actionSidebar).toBeVisible();
  await expect(actionSidebar).toContainText("Action details");
  await expect(actionSidebar).toContainText("Payload");
  await expect(actionSidebar).toContainText("Action type");
  await expect(actionSidebar.locator("table.processing-detail-table")).toBeVisible();
  await expect(actionSidebar.locator(".processing-detail-group")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(actionSidebar).toHaveCount(0);

  await page.getByTestId("artifact-item").first().click();
  await expect(actionSidebar).toBeVisible();
  await expect(actionSidebar).toContainText("Artifact details");
  await expect(actionSidebar).toContainText("Artifact kind");
  await expect(actionSidebar.locator(".payload-fields").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actionSidebar).toHaveCount(0);

  await page.getByRole("button", { name: "Reason now" }).click();
  await expect(page.getByTestId("reasoning-entry")).toHaveCount(2, {
    timeout: 15_000,
  });
  await expect(page.locator(".reasoning-elapsed")).toHaveCount(1);
  await expect(page.locator(".reasoning-elapsed")).toContainText("later");

  const reasoningEntry = page.getByTestId("reasoning-entry").first();
  await expect(reasoningEntry.getByTestId("reasoning-time")).toBeVisible();
  await expect(reasoningEntry).not.toContainText("Tok/s");
  await expect(reasoningEntry).not.toContainText("tok/s");
  await reasoningEntry.click();
  const reasoningSidebar = page.getByTestId("reasoning-detail-sidebar");
  await expect(reasoningSidebar).toBeVisible();
  await expect(reasoningSidebar).toContainText("Reasoning details");
  await expect(reasoningSidebar).toContainText("Reasoning result");
  await expect(reasoningSidebar).toContainText("System prompt");
  await expect(reasoningSidebar).toContainText("Model input");
  await expect(reasoningSidebar).toContainText("Live transcript");
  await expect(reasoningSidebar).toContainText("Engine");
  await expect(reasoningSidebar).toContainText("Model");
  await expect(reasoningSidebar).toContainText("Throughput");
  await expect(reasoningSidebar).toContainText("tok/s");
  await expect(
    reasoningSidebar.locator("table.processing-detail-table"),
  ).toBeVisible();
  await expect(reasoningSidebar.locator(".processing-detail-group")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(reasoningSidebar).toHaveCount(0);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("layout profiles persist only explicitly saved arrangements", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "layout profiles e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sessions/${session.id}`);

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  await expect(page.getByTestId("live-layout-stacked")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("live-layout-stacked")).toHaveCount(0);
  await expect(page.locator(".session-grid")).toBeVisible();

  const gridPanes = page.locator(".session-grid > .resizable-pane");
  await gridPanes.nth(0).scrollIntoViewIfNeeded();
  const gridSplitter = page.locator(
    '.session-grid > .resizable-pane[data-pane-id="transcript"] > .pane-splitter',
  );
  await gridSplitter.scrollIntoViewIfNeeded();
  const gridSplitterBox = await gridSplitter.boundingBox();
  expect(gridSplitterBox).not.toBeNull();
  if (gridSplitterBox) {
    await page.mouse.move(
      gridSplitterBox.x + gridSplitterBox.width / 2,
      gridSplitterBox.y + gridSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      gridSplitterBox.x + gridSplitterBox.width / 2 + 60,
      gridSplitterBox.y + gridSplitterBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
  }
  const savedGridWidth = (await gridPanes.nth(0).boundingBox())?.width ?? 0;

  await page.getByRole("button", { name: "Layout style" }).click();
  await page.getByRole("option", { name: /Rectangular joined/ }).click();

  const profileTrigger = page.getByTestId("layout-profile-trigger");
  await expect(profileTrigger).toHaveClass(/button/);
  await expect(profileTrigger).not.toHaveClass(/dropdown-trigger/);
  await profileTrigger.click();
  await expect(page.getByTestId("layout-profile-modal")).toBeVisible();
  await page.getByTestId("layout-profile-name").fill("Wide transcript");
  await page.getByTestId("layout-profile-submit").click();
  await expect(profileTrigger).toHaveClass(/dropdown-trigger/);
  await expect(profileTrigger).toContainText("Wide transcript");

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  await page.getByRole("button", { name: "Visible areas" }).click();
  await page.getByRole("option", { name: /Conversation map/ }).click();
  await page.keyboard.press("Escape");
  const stackedSplitter = page.locator(
    '.live-layout-stacked > .resizable-pane[data-pane-id="meter"] > .pane-splitter',
  );
  await stackedSplitter.scrollIntoViewIfNeeded();
  const stackedSplitterBox = await stackedSplitter.boundingBox();
  expect(stackedSplitterBox).not.toBeNull();
  if (stackedSplitterBox) {
    await page.mouse.move(
      stackedSplitterBox.x + stackedSplitterBox.width / 2,
      stackedSplitterBox.y + stackedSplitterBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      stackedSplitterBox.x + stackedSplitterBox.width / 2 + 50,
      stackedSplitterBox.y + stackedSplitterBox.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
  }
  const savedStackedMeterWidth =
    (await page
      .locator('.live-layout-stacked > .resizable-pane[data-pane-id="meter"]')
      .boundingBox())?.width ?? 0;

  await profileTrigger.click();
  await page.getByTestId("layout-profile-save-new").click();
  await page.getByTestId("layout-profile-name").fill("Stacked review");
  await page.getByTestId("layout-profile-submit").click();
  await expect(profileTrigger).toContainText("Stacked review");

  await page.reload();
  await expect(page.getByTestId("live-layout-stacked")).toBeVisible();
  await expect(page.locator(".conversation-panel")).toHaveCount(0);
  await expect(page.getByTestId("layout-profile-trigger")).toContainText(
    "Stacked review",
  );
  const restoredStackedMeter = await page
    .locator('.live-layout-stacked > .resizable-pane[data-pane-id="meter"]')
    .boundingBox();
  expect(restoredStackedMeter).not.toBeNull();
  if (restoredStackedMeter) {
    expect(Math.abs(restoredStackedMeter.width - savedStackedMeterWidth)).toBeLessThan(3);
  }

  await page.getByTestId("layout-profile-trigger").click();
  await page.getByRole("option", { name: "Wide transcript" }).click();
  await expect(page.locator(".session-grid")).toBeVisible();
  await expect(page.locator(".conversation-panel")).toBeVisible();
  await expect(page.locator(".live-tabpanel")).toHaveClass(/live-style-flat/);
  const restoredGrid = await page
    .locator(".session-grid > .resizable-pane")
    .nth(0)
    .boundingBox();
  expect(restoredGrid).not.toBeNull();
  if (restoredGrid) {
    expect(Math.abs(restoredGrid.width - savedGridWidth)).toBeLessThan(3);
  }

  await page.getByTestId("layout-profile-trigger").click();
  await page.getByTestId("layout-profile-reset").click();
  await expect(page.locator(".live-tabpanel")).not.toHaveClass(/live-style-flat/);
  await expect(page.locator(".conversation-panel")).toBeVisible();
  await expect(page.getByTestId("layout-profile-trigger")).toContainText(
    "Default layout",
  );
  const defaultGrid = await page
    .locator(".session-grid > .resizable-pane")
    .nth(0)
    .boundingBox();
  expect(defaultGrid).not.toBeNull();
  if (defaultGrid) {
    expect(Math.abs(defaultGrid.width - savedGridWidth)).toBeGreaterThan(20);
  }
  await page.reload();
  await expect(page.locator(".live-layout-stacked")).toHaveCount(0);
  await expect(page.locator(".live-tabpanel")).not.toHaveClass(/live-style-flat/);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("layout profiles can be overwritten, renamed and deleted", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "layout profile editing e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sessions/${session.id}`);

  const profileTrigger = page.getByTestId("layout-profile-trigger");
  await profileTrigger.click();
  await page.getByTestId("layout-profile-name").fill("Alpha");
  await page.getByTestId("layout-profile-submit").click();
  await expect(profileTrigger).toContainText("Alpha");
  await expect(profileTrigger).toHaveClass(/dropdown-trigger/);

  await page.getByRole("button", { name: "Layout style" }).click();
  await page.getByRole("option", { name: /Rectangular joined/ }).click();
  await expect(page.locator(".live-tabpanel")).toHaveClass(/live-style-flat/);

  await profileTrigger.click();
  await page
    .getByRole("button", { name: "Overwrite Alpha with current layout" })
    .click();
  await expect(profileTrigger).toContainText("Alpha");
  await page.reload();
  await expect(profileTrigger).toContainText("Alpha");
  await expect(page.locator(".live-tabpanel")).toHaveClass(/live-style-flat/);

  await profileTrigger.click();
  await page.getByRole("button", { name: "Rename Alpha" }).click();
  await expect(page.getByTestId("layout-profile-modal")).toContainText(
    "Rename layout profile",
  );
  await page.getByTestId("layout-profile-name").fill("Beta");
  await page.getByTestId("layout-profile-submit").click();
  await expect(profileTrigger).toContainText("Beta");
  await page.reload();
  await expect(profileTrigger).toContainText("Beta");
  await expect(page.locator(".live-tabpanel")).toHaveClass(/live-style-flat/);

  await profileTrigger.click();
  await page.getByRole("button", { name: "Delete Beta" }).click();
  await expect(page.getByTestId("layout-profile-modal")).toContainText(
    "Delete layout profile",
  );
  await page.getByTestId("layout-profile-delete-confirm").click();
  await expect(profileTrigger).toHaveClass(/button/);
  await expect(profileTrigger).not.toHaveClass(/dropdown-trigger/);
  await expect(profileTrigger).toContainText("Save layout");
  await expect(page.locator(".live-tabpanel")).not.toHaveClass(/live-style-flat/);

  await page.reload();
  await expect(page.getByTestId("layout-profile-trigger")).toContainText(
    "Save layout",
  );
  await expect(page.locator(".live-tabpanel")).not.toHaveClass(/live-style-flat/);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
