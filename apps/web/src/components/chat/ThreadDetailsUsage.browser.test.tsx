import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ThreadDetailsContext } from "./ThreadDetailsUsage";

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

it("lists what fills the context on hover, for a harness that reports it", async () => {
  const usage = {
    usedTokens: 103_674,
    maxTokens: 1_000_000,
    limitTokens: 367_000,
    usedPercentage: 28.2,
    autoCompactThreshold: 367_000,
    inputTokens: 103_666,
    cachedInputTokens: 94_765,
    outputTokens: 8,
    breakdown: {
      systemPrompt: 4_640,
      tools: 11_235,
      mcp: 9_237,
      rules: 12_218,
      skills: 7_111,
      subagents: 1_170,
    },
  } as never;
  await using _screen = await render(<ThreadDetailsContext usage={usage} />, { router: false });
  const row = page.getByLabelText("Context: 28% used", { exact: false });
  await expect.element(row).toHaveAccessibleName(/Conversation: 58k/);
  await userEvent.hover(row);
  await expect.element(page.getByText("Rules and memory")).toBeVisible();
  await expect.element(page.getByText("Conversation", { exact: true })).toBeVisible();
});
