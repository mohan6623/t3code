import "~/index.css";

import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";

const instanceId = ProviderInstanceId.make("codex");

function Picker({ keybindings = [] }: { keybindings?: ResolvedKeybindingsConfig }) {
  const [model, setModel] = useState("original");
  return (
    <>
      <output aria-label="Selected model">{model}</output>
      <ProviderModelPicker
        environmentId={null}
        activeInstanceId={instanceId}
        model={model}
        lockedProvider={null}
        instanceEntries={deriveProviderInstanceEntries([
          {
            instanceId,
            driver: ProviderDriverKind.make("codex"),
            enabled: true,
            installed: true,
            version: null,
            status: "ready",
            auth: { status: "authenticated" },
            checkedAt: "2026-01-01T00:00:00.000Z",
            models: [],
            slashCommands: [],
            skills: [],
          },
        ])}
        keybindings={keybindings}
        modelOptionsByInstance={
          new Map([
            [
              instanceId,
              [
                { slug: "original", name: "Original model" },
                { slug: "target", name: "Target model" },
              ],
            ],
          ])
        }
        triggerAriaLabel="Choose model"
        onInstanceModelChange={(_, selected) => setModel(selected)}
      />
    </>
  );
}

it("keeps composition keys out of model selection and dismissal", async () => {
  await using screen = await render(<Picker />);
  await page.getByRole("button", { name: "Choose model" }).click();
  const search = page.getByPlaceholder("Search models...");
  await search.fill("Target");
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();

  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ["Enter", "Escape"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        ...nativeEvent,
        bubbles: true,
        cancelable: true,
      });
      await act(() => search.element().dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
      await expect.element(search).toBeVisible();
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");
    }
  }

  await userEvent.keyboard("{Enter}");
  await expect.element(search).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("target");
  await page.getByRole("button", { name: "Choose model" }).click();
  await expect.element(search).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});

it("folds the search into the provider row until it is opened or typed into", async () => {
  await using _screen = await render(<Picker />);
  await page.getByRole("button", { name: "Choose model" }).click();
  const search = page.getByPlaceholder("Search models...");
  const providers = page.getByRole("toolbar", { name: "Providers" });
  await expect.element(search).toHaveFocus();
  await expect.element(providers).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Search models" }).click();
  await expect.element(providers).not.toBeInTheDocument();
  await expect.element(search).toHaveFocus();
  await page.getByRole("button", { name: "Close search" }).click();
  await expect.element(providers).toBeVisible();
  await expect.element(search).toHaveFocus();

  await userEvent.keyboard("targ");
  await expect.element(search).toHaveValue("targ");
  await expect.element(providers).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(providers).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});

it("moves a model that is held and dragged, without picking it", async () => {
  await using screen = await render(<Picker />);
  await page.getByRole("button", { name: "Choose model" }).click();
  const names = () =>
    [...document.querySelectorAll('[role="option"]')]
      .toSorted((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((row) => row.textContent);
  await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();
  await expect.poll(names).toEqual(["Original model", "Target model"]);

  const row = page.getByRole("option", { name: /Target model/ }).element();
  const from = row.getBoundingClientRect();
  const pointer = (type: string, target: EventTarget, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        isPrimary: true,
        pointerType: "mouse",
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: from.left + 40,
        clientY: y,
      }),
    );
  pointer("pointerdown", row, from.top + 10);
  const held = () => document.querySelector("[data-dragging]");
  await expect.poll(() => held()?.textContent).toBe("Target model");
  pointer("pointermove", document, from.top - 25);
  await expect
    .poll(() => held()!.getBoundingClientRect().top - from.top)
    .toBeLessThan(-from.height / 2);
  await act(() => {
    pointer("pointerup", document, from.top - 25);
    held()!
      .querySelector('[role="option"]')!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });

  await expect.poll(names).toEqual(["Target model", "Original model"]);
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("original");
  await expect.element(page.getByRole("toolbar", { name: "Providers" })).toBeVisible();
});
