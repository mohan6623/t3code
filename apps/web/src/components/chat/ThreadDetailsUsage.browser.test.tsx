import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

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
