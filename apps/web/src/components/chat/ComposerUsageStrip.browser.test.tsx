import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { ComposerSurface } from "./ComposerSurface";
import { ComposerUsageStrip } from "./ComposerUsageStrip";

const NOW = Date.parse("2026-12-05T07:00:00.000Z");

function makeProvider(
  id: string,
  driver: string,
  displayName: string,
  windows: readonly ServerProviderUsageWindow[],
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", label: "Google account" },
    checkedAt: "2026-12-05T06:59:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-12-05T06:59:00.000Z",
      windows,
    },
  };
}

function withStorage(entries: Record<string, string>) {
  const previous = new Map<string, string | null>();
  for (const [key, value] of Object.entries(entries)) {
    previous.set(key, window.localStorage.getItem(key));
    window.localStorage.setItem(key, value);
  }
  return {
    [Symbol.dispose]() {
      for (const [key, value] of previous) {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      }
    },
  };
}

it("shows Antigravity Gemini usage, Others labels, cache timer, and anchors the popup above a centered trigger", async () => {
  using _now = vi.spyOn(Date, "now").mockReturnValue(NOW);
  using _storage = withStorage({
    "t3code:usage-badge-split-rows": "true",
    "t3code:usage-panel-current-open": "true",
    "t3code:usage-panel-summary-style": JSON.stringify("signal"),
  });

  const antigravity = makeProvider("antigravity", "antigravity", "Antigravity", [
    { id: "3p-5h", label: "Claude and GPT models · 5-hour", kind: "session", usedPercent: 0 },
    {
      id: "gemini-5h",
      label: "Gemini Models · 5-hour",
      kind: "session",
      usedPercent: 8,
      resetsAt: "2026-12-05T10:03:00.000Z",
    },
    { id: "3p-weekly", label: "Claude and GPT models · Weekly", kind: "weekly", usedPercent: 0 },
    {
      id: "gemini-weekly",
      label: "Gemini Models · Weekly",
      kind: "weekly",
      usedPercent: 4,
      resetsAt: "2026-12-10T12:00:00.000Z",
    },
  ]);
  // Enough other subscriptions that the open panel is taller than half the viewport,
  // reproducing the centered-composer collision where fallbackAxisSide previously threw it sideways.
  const others = Array.from({ length: 8 }, (_, index) =>
    makeProvider(`other-${index}`, "codex", `Account ${index + 1}`, [
      {
        id: "primary",
        label: "5-hour",
        kind: "session",
        usedPercent: 10 + index,
        resetsAt: "2026-12-05T11:00:00.000Z",
      },
      {
        id: "secondary",
        label: "Weekly",
        kind: "weekly",
        usedPercent: 20 + index,
        resetsAt: "2026-12-10T07:00:00.000Z",
      },
    ]),
  );

  await page.viewport(1280, 720);
  await using screen = await render(
    <div className="flex h-screen w-screen items-center justify-center">
      <ComposerUsageStrip
        provider={antigravity}
        providers={[antigravity, ...others]}
        environmentId={EnvironmentId.make("env-1")}
        modelSlug="gemini-4-neon"
        lastRun={{ completedAt: "2026-12-05T06:58:00.000Z" }}
      />
    </div>,
  );

  const trigger = screen.getByRole("button", { name: "Antigravity usage limits" });
  await expect.element(trigger).toBeVisible();
  const triggerText = trigger.element().textContent ?? "";
  expect(triggerText).toContain("8%");
  expect(triggerText).toContain("4%");
  expect(triggerText).toContain("3h 3m");
  expect(triggerText).toContain("5d 5h");
  expect(triggerText).toContain("2h");

  await trigger.click();
  const popup = page.getByText("Usage limits");
  await expect.element(popup).toBeVisible();

  // Gemini rows appear first; Claude and GPT rows are shortened to "Others" underneath.
  const popupEl = popup.element().closest<HTMLElement>("[data-slot=popover-popup]")!;
  const labels = Array.from(popupEl.querySelectorAll("span.truncate.font-medium")).map(
    (node) => node.textContent,
  );
  expect(labels.slice(1, 5)).toEqual([
    "Gemini Models · 5-hour",
    "Gemini Models · Weekly",
    "Others · 5-hour",
    "Others · Weekly",
  ]);

  // Popup stays directly above the centered trigger (never jumps sideways to the right/top corner).
  await vi.waitFor(() => {
    const triggerRect = trigger.element().getBoundingClientRect();
    const popupRect = popupEl.getBoundingClientRect();
    expect(popupRect.bottom).toBeLessThanOrEqual(triggerRect.top + 1);
    expect(popupRect.left).toBeGreaterThanOrEqual(triggerRect.left - 2);
    expect(popupRect.left).toBeLessThan(triggerRect.right);
  });
});

it("does not leave an empty reset-time column in the compact composer badge when resets are absent", async () => {
  using _now = vi.spyOn(Date, "now").mockReturnValue(NOW);
  using _storage = withStorage({
    "t3code:usage-badge-split-rows": "true",
    "t3code:usage-panel-summary-style": JSON.stringify("signal"),
  });

  const noResets = makeProvider("antigravity", "antigravity", "Antigravity", [
    { id: "3p-5h", label: "Claude and GPT models · 5-hour", kind: "session", usedPercent: 0 },
    { id: "3p-weekly", label: "Claude and GPT models · Weekly", kind: "weekly", usedPercent: 0 },
  ]);

  await using screen = await render(
    <ComposerUsageStrip
      provider={noResets}
      providers={[noResets]}
      environmentId={EnvironmentId.make("env-1")}
      modelSlug="gemini-4-neon"
      lastRun={null}
    />,
  );

  const trigger = screen.getByRole("button", { name: "Antigravity usage limits" });
  await expect.element(trigger).toBeVisible();

  const triggerRect = trigger.element().getBoundingClientRect();
  const lastPercent = Array.from(trigger.element().querySelectorAll("span"))
    .filter((node) => node.textContent === "0%")
    .at(-1)!;
  const percentRect = lastPercent.getBoundingClientRect();
  // Only the button's px-1.5 (6px) padding should sit after the percentage text.
  expect(triggerRect.right - percentRect.right).toBeLessThan(12);
});

it.each(["signal", "bars", "dots"])(
  "keeps each limit's %s on the centre line of its figures, clear of the dock's edges",
  async (style) => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(NOW);
    using _storage = withStorage({
      "t3code:usage-badge-split-rows": "true",
      "t3code:usage-panel-summary-style": JSON.stringify(style),
    });
    const claude = makeProvider("claude", "claudeAgent", "Work", [
      { id: "session", label: "Session", kind: "session", usedPercent: 10 },
      {
        id: "weekly",
        label: "Weekly",
        kind: "weekly",
        usedPercent: 70,
        resetsAt: "2026-12-10T12:00:00.000Z",
      },
    ]);
    await using screen = await render(
      <ComposerSurface.ContextStrip data-testid="dock">
        <ComposerUsageStrip
          provider={claude}
          providers={[claude]}
          environmentId={EnvironmentId.make("env-1")}
          lastRun={null}
        />
      </ComposerSurface.ContextStrip>,
    );
    const dock = screen.getByTestId("dock").element().getBoundingClientRect();
    const trigger = screen.getByRole("button", { name: "Work usage limits" }).element();
    const centre = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return (rect.top + rect.bottom) / 2;
    };
    const figure = (text: string) =>
      Array.from(trigger.querySelectorAll("span")).findLast((node) => node.textContent === text)!;
    const figures = [figure("10%"), figure("70%")];
    const shapes = figures[0]!.closest("[data-strip-fold]")!.previousElementSibling!.children;
    figures.forEach((node, index) => {
      expect(Math.abs(centre(node) - centre(shapes[index]!))).toBeLessThan(0.75);
    });
    expect(Math.abs(centre(figures[1]!) - centre(figure("5d 5h")))).toBeLessThan(0.25);
    expect(figures[0]!.getBoundingClientRect().top - dock.top).toBeGreaterThan(3.5);
    expect(dock.bottom - figures[1]!.getBoundingClientRect().bottom).toBeGreaterThan(3.5);
  },
);
