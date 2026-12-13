import "~/index.css";

import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ThreadDetailsContext, ThreadDetailsUsage } from "./ThreadDetailsUsage";

const checkedAt = "2026-12-13T05:00:00.000Z";
const instanceId = ProviderInstanceId.make("claudeAgent");

const provider: ServerProvider = {
  instanceId,
  driver: ProviderDriverKind.make("claudeAgent"),
  displayName: "Claude",
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated", type: "subscription" },
  checkedAt,
  models: [],
  slashCommands: [],
  skills: [],
  usageLimits: {
    checkedAt,
    windows: [
      { id: "five_hour", kind: "session", label: "Session", usedPercent: 23 },
      { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 55 },
    ],
  },
} as ServerProvider;

it("shows each limit window as a tile with the share left, under the provider", async () => {
  await using screen = await render(
    <ThreadDetailsUsage
      environmentId={EnvironmentId.make("environment:test")}
      providerInstanceId={instanceId}
      model={null}
      providers={[provider]}
      sources={[]}
    />,
  );
  await expect.element(page.getByText("Claude")).toBeVisible();
  await expect.element(page.getByText("Left")).toBeVisible();
  const tiles = [...screen.container.querySelectorAll("a[href='/usage']")];
  expect(tiles.map((tile) => tile.textContent)).toEqual(["Session77%", "Weekly45%"]);
});

it("compacts from the Context row, and says why when it cannot", async () => {
  const onCompact = vi.fn();
  const usage = { usedTokens: 1000, maxTokens: 10_000, usedPercentage: 10 } as never;
  await using screen = await render(<ThreadDetailsContext usage={usage} onCompact={onCompact} />, {
    router: false,
  });
  await page.getByRole("button", { name: "Compact context" }).click();
  expect(onCompact).toHaveBeenCalledOnce();

  await screen.rerender(
    <ThreadDetailsContext
      usage={usage}
      onCompact={onCompact}
      compactUnavailableReason="Compacting is unavailable right now"
    />,
  );
  await expect
    .element(page.getByRole("button", { name: "Compact context" }))
    .toHaveAttribute("aria-disabled", "true");
});
