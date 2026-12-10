import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it } from "vite-plus/test";

import "~/index.css";

import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "~/hooks/useSettings";
import { render } from "../../../test/render";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./menu";
import { Sidebar, SidebarProvider, SidebarTrigger } from "./sidebar";

function PeekHarness() {
  return (
    <SidebarProvider defaultOpen={false}>
      <Sidebar collapsible="offcanvas">
        <Menu>
          <MenuTrigger>Sidebar menu</MenuTrigger>
          <MenuPopup>
            <MenuItem>Sidebar item</MenuItem>
          </MenuPopup>
        </Menu>
      </Sidebar>
      <main className="fixed inset-y-0 right-0 w-1/2">
        Chat
        <div role="menu" aria-label="Chat menu" />
      </main>
    </SidebarProvider>
  );
}

describe("Sidebar peek", () => {
  it.each([
    ["a menu elsewhere on the page", false],
    ["a missed mouseleave", true],
  ])("ends when the pointer moves over the chat despite %s", async (_, missLeave) => {
    await page.viewport(1280, 800);
    await using screen = await render(<PeekHarness />, { router: false /* no routes involved */ });
    const sidebar = screen.container.querySelector<HTMLElement>('[data-slot="sidebar"]')!;
    await userEvent.hover(screen.container.querySelector('[data-slot="sidebar-peek-edge"]')!);
    await expect.element(sidebar).toHaveAttribute("data-peek", "true");
    await userEvent.hover(screen.getByRole("button", { name: "Sidebar menu" }));

    // React derives mouseleave from mouseout/mouseover, so hiding them from it drops the leave.
    const hideBoundaryEvents = (event: Event) => event.stopPropagation();
    if (missLeave) {
      window.addEventListener("mouseout", hideBoundaryEvents, true);
      window.addEventListener("mouseover", hideBoundaryEvents, true);
    }
    await userEvent.hover(screen.getByText("Chat"));
    window.removeEventListener("mouseout", hideBoundaryEvents, true);
    window.removeEventListener("mouseover", hideBoundaryEvents, true);

    await expect.element(sidebar).not.toHaveAttribute("data-peek");
  });
});

it("restores collapsed and expanded desktop state after remounting", async () => {
  await page.viewport(1280, 800);
  const storageKey = "sidebar_persistence_test";
  localStorage.removeItem(storageKey);
  const layout = () => (
    <SidebarProvider storageKey={storageKey}>
      <SidebarTrigger />
    </SidebarProvider>
  );
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(trigger);
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  }
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(trigger);
  }
  await using screen = await render(layout(), { router: false /* no routes involved */ });
  await expect
    .element(screen.getByRole("button", { name: "Toggle Sidebar" }))
    .toHaveAttribute("aria-pressed", "true");
  localStorage.removeItem(storageKey);
});
