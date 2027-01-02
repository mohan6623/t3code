import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { act, render } from "../../../test/render";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./menu";
import { SharedTooltipProvider, SharedTooltipTrigger } from "./shared-tooltip";
import {
  Sidebar,
  SidebarContent,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "./sidebar";

function SidebarLayoutProbe() {
  return <p>{useSidebar().isMobile ? "Narrow layout" : "Wide layout"}</p>;
}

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
        <div className="drag-region" data-testid="sidebar-footer" />
      </Sidebar>
      <main className="fixed inset-y-0 right-0 w-1/2">
        <header className="drag-region" data-testid="chat-header" />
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

  // The OS takes the mouse over a window drag region, so one under the peek ends it.
  it("turns off window drag regions only while it lasts", async () => {
    await page.viewport(1280, 800);
    await using screen = await render(<PeekHarness />, { router: false /* no routes involved */ });
    const sidebar = screen.container.querySelector<HTMLElement>('[data-slot="sidebar"]')!;
    const dragRegions = () =>
      ["sidebar-footer", "chat-header"].map((id) =>
        getComputedStyle(screen.getByTestId(id).element()).getPropertyValue("-webkit-app-region"),
      );
    expect(dragRegions()).toEqual(["drag", "drag"]);

    await userEvent.hover(screen.container.querySelector('[data-slot="sidebar-peek-edge"]')!);
    await expect.element(sidebar).toHaveAttribute("data-peek", "true");
    expect(dragRegions()).toEqual(["none", "none"]);

    await userEvent.hover(screen.getByText("Chat"));
    await expect.element(sidebar).not.toHaveAttribute("data-peek");
    expect(dragRegions()).toEqual(["drag", "drag"]);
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

it("does not reopen the narrow sidebar after the window was widened", async () => {
  await page.viewport(504, 892);
  await using screen = await render(
    <SidebarProvider>
      <SidebarTrigger />
      <SidebarLayoutProbe />
    </SidebarProvider>,
    { router: false /* no routes involved */ },
  );
  const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(trigger);
  await expect.element(trigger).toHaveAttribute("aria-pressed", "true");

  await page.viewport(1440, 900);
  await expect.element(screen.getByText("Wide layout")).toBeVisible();
  await page.viewport(504, 892);
  await expect.element(screen.getByText("Narrow layout")).toBeVisible();
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
});

async function renderResizableSidebar() {
  await page.viewport(1280, 800);
  const onResize = vi.fn();
  const onReset = vi.fn();
  const screen = await render(
    <SidebarProvider data-panel-animations="false">
      <Sidebar resizable={{ collapseOnResize: true, minWidth: 208, maxWidth: 520, onResize }}>
        <SidebarRail onDoubleClick={onReset} />
      </Sidebar>
    </SidebarProvider>,
    { router: false /* no routes involved */ },
  );
  const rail = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-rail"]')!;
  // Synthetic pointer events have no browser pointer to capture.
  rail.setPointerCapture = () => {};
  const pointer = (type: string, clientX: number) =>
    act(() => rail.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX })));
  return {
    onResize,
    onReset,
    rail,
    pointer,
    sidebar: screen.container.querySelector<HTMLElement>('[data-slot="sidebar"]')!,
    [Symbol.asyncDispose]: () => screen[Symbol.asyncDispose](),
  };
}

it("keeps the dragged width when a resize is interrupted, unless it was about to collapse", async () => {
  await using h = await renderResizableSidebar();
  const interruptions = [
    () => act(() => window.dispatchEvent(new Event("blur"))),
    () => h.pointer("pointercancel", 0),
  ];
  for (const interrupt of interruptions) {
    h.onResize.mockClear();
    const start = h.sidebar.querySelector('[data-slot="sidebar-container"]')!.clientWidth;
    await h.pointer("pointerdown", 300);
    await h.pointer("pointermove", 340);
    await interrupt();
    expect(h.onResize).toHaveBeenCalledOnce();
    expect(h.onResize.mock.lastCall![0]).toBeCloseTo(start + 40, -1);

    h.onResize.mockClear();
    await h.pointer("pointerdown", 300);
    await h.pointer("pointermove", 0);
    await interrupt();
    expect(h.onResize).not.toHaveBeenCalled();
    expect(h.sidebar.dataset.state).toBe("expanded");
  }
});

it("resets the width on a double-click, but not on one that ended a drag", async () => {
  await using h = await renderResizableSidebar();
  const doubleClick = () =>
    act(() => h.rail.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));

  await h.pointer("pointerdown", 300);
  await h.pointer("pointermove", 340);
  await h.pointer("pointerup", 340);
  await doubleClick();
  expect(h.onReset).not.toHaveBeenCalled();

  h.onResize.mockClear();
  await h.pointer("pointerdown", 340);
  await h.pointer("pointerup", 340);
  await doubleClick();
  expect(h.onReset).toHaveBeenCalledOnce();
  expect(h.onResize).not.toHaveBeenCalled();
});

it("closes a sidebar row's tooltip as soon as the sidebar scrolls", async () => {
  await using screen = await render(
    <SharedTooltipProvider>
      <div className="flex h-48 w-64 flex-col">
        <SidebarContent>
          <SharedTooltipTrigger label="Thread details" render={<button type="button" />}>
            Thread
          </SharedTooltipTrigger>
          <div className="h-96 shrink-0" />
        </SidebarContent>
      </div>
    </SharedTooltipProvider>,
  );
  const row = screen.getByRole("button", { name: "Thread" });
  await userEvent.hover(row);
  await expect.element(page.getByText("Thread details")).toBeVisible();

  // One pixel keeps the pointer over the row, so only the scroll can close it.
  const viewport = row.element().closest('[data-slot="scroll-area-viewport"]')!;
  viewport.scrollTop = 1;
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(1));
  await expect.element(page.getByText("Thread details")).not.toBeInTheDocument();
});
