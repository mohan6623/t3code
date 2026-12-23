import { lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { OwnerWindowContext } from "../../lib/ownerWindow";
import { isMacPlatform } from "~/lib/utils";
import { PortalContainerContext } from "../ui/portal-container";
import { ExpandedImageDialog, VIEWER_TOOLBAR_PINNED_KEY } from "./ExpandedImageDialog";
import { ZoomableImage } from "./ZoomableImage";

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

// Fork: the test page cannot take the real screen, so these stand in for the Fullscreen API.
function stubFullscreen(api: {
  element: () => Element | null;
  request: () => Promise<void>;
  exit: () => Promise<void>;
}) {
  const root = document.documentElement;
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, get: () => true },
    fullscreenElement: { configurable: true, get: api.element },
    exitFullscreen: { configurable: true, value: api.exit },
  });
  Object.defineProperty(root, "requestFullscreen", { configurable: true, value: api.request });
  return {
    [Symbol.dispose]: () => {
      for (const key of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"])
        Reflect.deleteProperty(document, key);
      Reflect.deleteProperty(root, "requestFullscreen");
    },
  };
}

const refuseFullscreen = () =>
  stubFullscreen({
    element: () => null,
    request: () => Promise.reject(new TypeError("Permissions check failed")),
    exit: async () => {},
  });

// Fork: real mouse input, so a press, a drag and a hover reach the viewer as a person's would.
function mouseAt(
  type: "mousePressed" | "mouseMoved" | "mouseReleased",
  x: number,
  y: number,
  held = type === "mousePressed",
) {
  const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return cdp().send("Input.dispatchMouseEvent", {
    type,
    x: frame.left + x,
    y: frame.top + y,
    button: type === "mouseMoved" && !held ? "none" : "left",
    buttons: held ? 1 : 0,
    clickCount: 1,
  });
}

// Fork: the pin is stored for every viewer, so a test starts and ends without one.
function freshToolbarPin() {
  localStorage.removeItem(VIEWER_TOOLBAR_PINNED_KEY);
  return { [Symbol.dispose]: () => localStorage.removeItem(VIEWER_TOOLBAR_PINNED_KEY) };
}

function canvasImage(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Expected a 2d canvas context");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png");
}

describe("ExpandedImageDialog", () => {
  it("cancels unfinished images when advancing and closing the gallery", async () => {
    const session = cdp();
    // Await the CDP events themselves: on a busy runner they arrive later than waitFor's 1s.
    const requests = [Promise.withResolvers<string>(), Promise.withResolvers<string>()];
    let requestCount = 0;
    const sent = (event: { requestId: string; request: { url: string } }) => {
      if (event.request.url.includes("/__test-pending/")) {
        requests[requestCount++]?.resolve(event.requestId);
      }
    };
    const cancellations = new Map<string, PromiseWithResolvers<void>>();
    const cancellation = (requestId: string) => {
      const pending = cancellations.get(requestId) ?? Promise.withResolvers<void>();
      cancellations.set(requestId, pending);
      return pending;
    };
    const failed = (event: { requestId: string; canceled?: boolean }) => {
      if (event.canceled) cancellation(event.requestId).resolve();
    };
    session.on("Network.requestWillBeSent", sent);
    session.on("Network.loadingFailed", failed);
    await session.send("Network.enable");
    try {
      const first = { src: "/__test-pending/gallery-one.png", name: "one.png" };
      const images = [first, { src: "/__test-pending/gallery-two.png", name: "two.png" }];
      // A discarded render must not keep the first slide's request alive.
      const Pending = lazy(() => Promise.withResolvers<never>().promise);
      await using screen = await render(
        <Suspense fallback={null}>
          <ZoomableImage {...first} onError={vi.fn()} />
          <Pending />
        </Suspense>,
        // The gallery handles slide navigation without reading or changing the route.
        { router: false },
      );
      await screen.rerender(
        <ExpandedImageDialog preview={{ images, index: 0 }} onClose={vi.fn()} />,
      );
      const firstRequest = await requests[0]!.promise;
      expect(requestCount).toBe(1);
      await userEvent.click(page.getByRole("button", { name: "Next media" }));
      await cancellation(firstRequest).promise;
      const secondRequest = await requests[1]!.promise;
      await screen.unmount();
      await cancellation(secondRequest).promise;
      expect(requestCount).toBe(2);
    } finally {
      session.off("Network.requestWillBeSent", sent);
      session.off("Network.loadingFailed", failed);
      await session.send("Network.disable");
    }
  });

  it("disables Draw on image when the image fails to load", async () => {
    const file = new File(["not an image"], "shot.png", { type: "image/png" });
    const edit = { file, name: "shot.png", mimeType: "image/png", save: vi.fn() };
    await using screen = await render(
      <ExpandedImageDialog
        preview={{
          images: [
            { src: "data:image/png;base64,AAAA", name: "shot.png", mimeType: "image/png", edit },
          ],
          index: 0,
        }}
        onClose={vi.fn()}
      />,
      { router: false },
    );

    await expect.element(screen.getByText(/could not be loaded|Image unavailable/)).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Draw on image" })).toBeDisabled();
  });

  it("Enter saves after using the canvas following a toolbar click", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const src = canvas.toDataURL("image/png");
    const file = new File([await (await fetch(src)).blob()], "shot.png", { type: "image/png" });
    const save = vi.fn(async (saved: File) => ({ src, file: saved }));
    const edit = { file, name: "shot.png", mimeType: "image/png", save };
    await using screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src, name: "shot.png", mimeType: "image/png", edit }], index: 0 }}
        onClose={vi.fn()}
      />,
      // The dialog renders no links and reads no route.
      { router: false },
    );

    await userEvent.click(screen.getByRole("button", { name: "Draw on image" }));
    const overlay = screen.getByRole("img", { name: "Draw on shot.png" });
    await expect.element(overlay).toBeVisible();
    const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number) =>
      cdp().send("Input.dispatchMouseEvent", {
        type,
        x: frame.left + x,
        y: frame.top + y,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    const strokeCount = () => overlay.element().querySelectorAll(":scope > path").length;
    const drawStroke = async (yOffset: number) => {
      const before = strokeCount();
      const box = overlay.element().getBoundingClientRect();
      await mouse("mousePressed", box.left + 10, box.top + yOffset);
      await mouse("mouseMoved", box.left + 40, box.top + yOffset);
      await mouse("mouseReleased", box.left + 40, box.top + yOffset);
      await vi.waitFor(() => expect(strokeCount()).toBe(before + 1));
    };
    const erase = screen.getByRole("button", { name: "Erase a stroke (E)" });
    const done = screen.getByRole("button", { name: "Done" });

    for (const yOffset of [12, 36]) await drawStroke(yOffset);

    await userEvent.click(erase);
    await expect.element(erase).toHaveFocus();
    const box = overlay.element().getBoundingClientRect();
    await mouse("mousePressed", box.left + 25, box.top + 36);
    await mouse("mouseReleased", box.left + 25, box.top + 36);
    await vi.waitFor(() => expect(strokeCount()).toBe(1));
    await expect.element(done).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    await expect.element(done).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Draw on image" })).toHaveFocus();
  });

  it("undoes and switches tools on non-Latin layouts and keeps Dvorak mappings", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 120;
    const src = canvas.toDataURL("image/png");
    const file = new File([await (await fetch(src)).blob()], "shot.png", { type: "image/png" });
    const save = vi.fn(async (saved: File) => ({ src, file: saved }));
    const edit = { file, name: "shot.png", mimeType: "image/png", save };
    await using screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src, name: "shot.png", mimeType: "image/png", edit }], index: 0 }}
        onClose={vi.fn()}
      />,
      { router: false },
    );

    await userEvent.click(screen.getByRole("button", { name: "Draw on image" }));
    const overlay = screen.getByRole("img", { name: "Draw on shot.png" });
    await expect.element(overlay).toBeVisible();
    const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number) =>
      cdp().send("Input.dispatchMouseEvent", {
        type,
        x: frame.left + x,
        y: frame.top + y,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    const strokeCount = () => overlay.element().querySelectorAll(":scope > path").length;
    const drawStroke = async () => {
      const before = strokeCount();
      const box = overlay.element().getBoundingClientRect();
      await mouse("mousePressed", box.left + 10, box.top + 20);
      await mouse("mouseMoved", box.left + 45, box.top + 20);
      await mouse("mouseReleased", box.left + 45, box.top + 20);
      await vi.waitFor(() => expect(strokeCount()).toBe(before + 1));
    };
    const modMask = isMacPlatform(navigator.platform) ? 4 : 2;
    const press = async (key: string, code: string, vk: number, modifiers: number) => {
      await act(async () => {
        await cdp().send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key,
          code,
          modifiers,
          windowsVirtualKeyCode: vk,
        });
        await cdp().send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key,
          code,
          modifiers,
          windowsVirtualKeyCode: vk,
        });
      });
    };

    // Russian, Russian CapsLock and Greek layouts report a localized key with physical code KeyZ.
    for (const key of ["я", "Я", "ζ"]) {
      await drawStroke();
      await press(key, "KeyZ", 90, modMask);
      await vi.waitFor(() => expect(strokeCount()).toBe(0));
    }

    // On Dvorak physical KeyZ types ";", so it must not undo; physical Slash types "z" and does.
    await drawStroke();
    await press(";", "KeyZ", 186, modMask);
    expect(strokeCount()).toBe(1);
    await press("z", "Slash", 90, modMask);
    await vi.waitFor(() => expect(strokeCount()).toBe(0));

    // Tool letters follow the layout the same way: Russian types "у" on physical KeyE.
    await press("у", "KeyE", 69, 0);
    await expect
      .element(screen.getByRole("button", { name: "Erase a stroke (E)" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it("picking a color swatch while typing a text label recolors the preview and saved image", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 240;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Expected a 2d canvas context");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL("image/png");
    const file = new File([await (await fetch(src)).blob()], "shot.png", { type: "image/png" });
    let savedFile: File | null = null;
    const save = vi.fn(async (saved: File) => {
      savedFile = saved;
      return { src, file: saved };
    });
    await using screen = await render(
      <ExpandedImageDialog
        preview={{
          images: [
            {
              src,
              name: "shot.png",
              mimeType: "image/png",
              edit: { file, name: "shot.png", mimeType: "image/png", save },
            },
          ],
          index: 0,
        }}
        onClose={vi.fn()}
      />,
      // The dialog renders no links and reads no route.
      { router: false },
    );

    await userEvent.click(screen.getByRole("button", { name: "Draw on image" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a text label (T)" }));
    const overlay = screen.getByRole("img", { name: "Draw on shot.png" });
    await expect.element(overlay).toBeVisible();
    const box = overlay.element().getBoundingClientRect();
    const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: frame.left + box.left + 80,
      y: frame.top + box.top + 80,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: frame.left + box.left + 80,
      y: frame.top + box.top + 80,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });

    const input = screen.getByRole("textbox", { name: "Text label" });
    await userEvent.type(input, "Bug");
    await userEvent.click(screen.getByRole("radio", { name: "Red" }));
    await userEvent.type(input, " here");
    await vi.waitFor(() => {
      const label = overlay.element().querySelector("text");
      expect(label?.textContent).toBe("Bug here");
      expect(label?.getAttribute("fill")).toBe("#ef4444");
      expect(label?.getAttribute("stroke")).toBe("rgba(0,0,0,0.6)");
    });

    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    if (!savedFile) throw new Error("Expected flattened image file");

    const bitmap = await createImageBitmap(savedFile);
    using _bitmap = { [Symbol.dispose]: () => bitmap.close() };
    const decoded = document.createElement("canvas");
    decoded.width = bitmap.width;
    decoded.height = bitmap.height;
    const decodedContext = decoded.getContext("2d");
    if (!decodedContext) throw new Error("Expected a 2d canvas context");
    decodedContext.drawImage(bitmap, 0, 0);
    const { data } = decodedContext.getImageData(0, 0, decoded.width, decoded.height);
    let redPixels = 0;
    let bluePixels = 0;
    for (let index = 0; index < data.length; index += 4) {
      const r = data[index]!;
      const g = data[index + 1]!;
      const b = data[index + 2]!;
      if (r > 180 && g < 120 && b < 120) redPixels += 1;
      else if (b > 150 && r < 120) bluePixels += 1;
    }
    expect(redPixels).toBeGreaterThan(0);
    expect(bluePixels).toBe(0);
  });

  // Fork: the viewer steps through the whole thread and zooms with a pinch.
  it("steps through every image with the arrow keys and shows the position", async () => {
    const pixel = (color: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = 40;
      canvas.height = 30;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Expected a 2d canvas context");
      context.fillStyle = color;
      context.fillRect(0, 0, 40, 30);
      return canvas.toDataURL("image/png");
    };
    const images = ["red", "green", "blue"].map((color) => ({
      src: pixel(color),
      name: `${color}.png`,
    }));
    await using screen = await render(
      <ExpandedImageDialog preview={{ images, index: 1 }} onClose={vi.fn()} />,
      { router: false },
    );

    await expect.element(screen.getByText("2 / 3")).toBeVisible();
    await expect.element(screen.getByText("green.png")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Close image preview" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(screen.getByText("3 / 3")).toBeVisible();
    await expect.element(screen.getByText("blue.png")).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(screen.getByText("1 / 3")).toBeVisible();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(screen.getByText("3 / 3")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Previous media" }));
    await expect.element(screen.getByText("2 / 3")).toBeVisible();
  });

  it("zooms with a pinch anywhere in the viewer and resets from its controls", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const src = canvas.toDataURL("image/png");
    await using screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src, name: "wide.png" }], index: 0 }}
        onClose={vi.fn()}
      />,
      { router: false },
    );
    const percent = screen.getByText(/^\d+%$/);
    const fit = screen.getByRole("button", { name: "Fit image" });
    await expect.element(percent).toHaveTextContent("100%");

    const region = screen.getByRole("region", { name: "wide.png, zoomable image" });
    const box = region.element().getBoundingClientRect();
    const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const pinches: boolean[] = [];
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("wheel", (event) => pinches.push(event.defaultPrevented), {
      signal: listener.signal,
    });
    // A trackpad pinch reaches the page as a ctrlKey wheel.
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: frame.left + box.left + box.width / 2,
      y: frame.top + box.top + box.height / 2,
      deltaX: 0,
      deltaY: -100,
      modifiers: 2,
    });
    await vi.waitFor(() => expect(percent.element().textContent).not.toBe("100%"));
    // The browser's own page zoom never sees it.
    expect(pinches).toEqual([true]);

    await userEvent.click(fit);
    await expect.element(percent).toHaveTextContent("100%");
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    await expect.element(percent).toHaveTextContent("150%");
    await userEvent.keyboard("0");
    await expect.element(percent).toHaveTextContent("100%");
  });

  it("fits an image to the pop-up and refits it when the pop-up fills the window", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 4000;
    canvas.height = 1000;
    await using screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src: canvas.toDataURL("image/png"), name: "wide.png" }], index: 0 }}
        onClose={vi.fn()}
      />,
      { router: false },
    );
    const region = screen.getByRole("region", { name: "wide.png, zoomable image" });
    const popup = screen.getByRole("dialog").element();
    const widths = () => [popup, region.element()].map((el) => el.getBoundingClientRect().width);
    // A border's width apart: no space is kept beside the image.
    const filled = () => expect(Math.abs(widths()[0]! - widths()[1]!)).toBeLessThan(4);
    await vi.waitFor(() => {
      expect(widths()[0]).toBeCloseTo(window.innerWidth * 0.95, 0);
      filled();
    });

    using _refused = refuseFullscreen();
    await userEvent.keyboard("f");
    await vi.waitFor(() => {
      expect(widths()[0]).toBe(window.innerWidth);
      filled();
    });
  });

  it("leaves full screen on Escape before it closes", async () => {
    using _refused = refuseFullscreen();
    const onClose = vi.fn();
    const images = ["one.png", "two.png"].map((name) => ({ src: PIXEL, name }));
    await using screen = await render(
      <ExpandedImageDialog preview={{ images, index: 0 }} onClose={onClose} />,
      { router: false },
    );
    const exit = screen.getByRole("button", { name: "Exit full screen (F)" });

    await expect.element(screen.getByRole("button", { name: "Close image preview" })).toHaveFocus();
    await userEvent.keyboard("f");
    await expect.element(exit).toBeVisible();
    // Stepping through the thread stays in full screen.
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(screen.getByText("2 / 2")).toBeVisible();
    await expect.element(exit).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByRole("button", { name: "Full screen (F)" })).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("follows the browser out of full screen and gives the screen back on close", async () => {
    const root = document.documentElement;
    let fullscreenElement: Element | null = null;
    const change = (element: Element | null) => {
      fullscreenElement = element;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    using _api = stubFullscreen({
      element: () => fullscreenElement,
      request: async () => change(root),
      exit: async () => change(null),
    });
    const screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src: PIXEL, name: "one.png" }], index: 0 }}
        onClose={vi.fn()}
      />,
      { router: false },
    );
    await userEvent.click(screen.getByRole("button", { name: "Full screen (F)" }));
    const exit = screen.getByRole("button", { name: "Exit full screen (F)" });
    await expect.element(exit).toBeVisible();
    expect(fullscreenElement).toBe(root);

    // The browser's own Escape only reports the change.
    await act(async () => change(null));
    await expect.element(screen.getByRole("button", { name: "Full screen (F)" })).toBeVisible();

    await userEvent.keyboard("f");
    await expect.element(exit).toBeVisible();
    expect(fullscreenElement).toBe(root);
    await screen.unmount();
    expect(fullscreenElement).toBeNull();
  });

  it("handles image annotation keyboard shortcuts in a thread pop-out", async () => {
    const popoutWindow = window.open("about:blank", "", "popup,width=640,height=480");
    if (popoutWindow === null) throw new Error("expected pop-out window to open");
    using _popout = { [Symbol.dispose]: () => popoutWindow.close() };
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 120;
    const src = canvas.toDataURL("image/png");
    const file = new File([await (await fetch(src)).blob()], "shot.png", { type: "image/png" });
    const save = vi.fn(async (saved: File) => ({ src, file: saved }));
    const edit = { file, name: "shot.png", mimeType: "image/png", save };

    await using _screen = await render(
      createPortal(
        <OwnerWindowContext value={popoutWindow}>
          <PortalContainerContext value={popoutWindow.document.body}>
            <ExpandedImageDialog
              preview={{
                images: [{ src, name: "shot.png", mimeType: "image/png", edit }],
                index: 0,
              }}
              onClose={vi.fn()}
            />
          </PortalContainerContext>
        </OwnerWindowContext>,
        popoutWindow.document.body,
      ),
      // The dialog renders no links and reads no route.
      { router: false },
    );

    const drawButton = await vi.waitFor(() => {
      const button = popoutWindow.document.querySelector<HTMLButtonElement>(
        'button[aria-label="Draw on image"]:not(:disabled)',
      );
      if (button === null) throw new Error("waiting for enabled Draw on image button");
      return button;
    });
    await act(async () => {
      drawButton.click();
    });

    const overlay = await vi.waitFor(() => {
      const svg = popoutWindow.document.querySelector<SVGSVGElement>(
        'svg[aria-label="Draw on shot.png"]',
      );
      if (svg === null) throw new Error("waiting for annotation overlay");
      return svg;
    });

    const PopoutKeyboardEvent = (popoutWindow as typeof window).KeyboardEvent;
    const PopoutPointerEvent = (popoutWindow as typeof window).PointerEvent;
    const press = (key: string, init: KeyboardEventInit = {}) =>
      act(async () => {
        (popoutWindow.document.activeElement ?? popoutWindow.document.body).dispatchEvent(
          new PopoutKeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
        );
      });

    // Tool shortcut `t` switches to Text tool in the pop-out.
    const textTool = popoutWindow.document.querySelector<HTMLButtonElement>(
      'button[aria-label="Add a text label (T)"]',
    );
    if (textTool === null) throw new Error("expected Text tool button");
    expect(textTool.getAttribute("aria-pressed")).toBe("false");
    await press("t");
    expect(textTool.getAttribute("aria-pressed")).toBe("true");

    // Clicking the canvas opens the text label input; Escape cancels only the label.
    const box = overlay.getBoundingClientRect();
    await act(async () => {
      overlay.dispatchEvent(
        new PopoutPointerEvent("pointerdown", {
          button: 0,
          buttons: 1,
          pointerId: 1,
          clientX: box.left + 40,
          clientY: box.top + 40,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    const labelInput = popoutWindow.document.querySelector<HTMLInputElement>(
      'input[aria-label="Text label"]',
    );
    if (labelInput === null) throw new Error("expected text label input");
    await press("Escape");
    expect(popoutWindow.document.querySelector('input[aria-label="Text label"]')).toBeNull();
    expect(
      popoutWindow.document.querySelector('svg[aria-label="Draw on shot.png"]'),
    ).not.toBeNull();

    // Committing a text label and pressing Mod+Z undoes it in the pop-out.
    const setInputValue = Object.getOwnPropertyDescriptor(
      (popoutWindow as typeof window).HTMLInputElement.prototype,
      "value",
    )?.set;
    if (!setInputValue) throw new Error("expected pop-out HTMLInputElement value setter");
    const PopoutEvent = (popoutWindow as typeof window).Event;
    await act(async () => {
      overlay.dispatchEvent(
        new PopoutPointerEvent("pointerdown", {
          button: 0,
          buttons: 1,
          pointerId: 2,
          clientX: box.left + 40,
          clientY: box.top + 40,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    const secondInput = popoutWindow.document.querySelector<HTMLInputElement>(
      'input[aria-label="Text label"]',
    );
    if (secondInput === null) throw new Error("expected second text label input");
    await act(async () => {
      setInputValue.call(secondInput, "Note");
      secondInput.dispatchEvent(new PopoutEvent("input", { bubbles: true }));
    });
    await press("Enter");
    expect(overlay.querySelector("text")?.textContent).toBe("Note");

    const modKey = isMacPlatform(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
    await press("z", modKey);
    expect(overlay.querySelector("text")).toBeNull();
  });
  it("closes on a press anywhere outside the image and its controls, never after a drag", async () => {
    const onClose = vi.fn();
    await using _screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src: canvasImage(400, 300), name: "wide.png" }], index: 0 }}
        onClose={onClose}
      />,
      { router: false },
    );
    const popup = page.getByRole("dialog").element().getBoundingClientRect();
    const toolbar = page.getByRole("group", { name: "Image viewer" });
    await expect.element(toolbar).toBeVisible();
    const row = toolbar.element().getBoundingClientRect();
    const image = page.getByRole("region", { name: "wide.png, zoomable image" });
    const box = image.element().getBoundingClientRect();

    // A press on the image zooms it, and a drag that starts beside it pans nothing and closes nothing.
    await mouseAt("mousePressed", box.left + 20, box.top + 20);
    await mouseAt("mouseReleased", box.left + 20, box.top + 20);
    await mouseAt("mousePressed", popup.left + 4, popup.bottom - 4);
    await mouseAt("mouseMoved", popup.left + 60, popup.bottom - 40, true);
    await mouseAt("mouseReleased", popup.left + 60, popup.bottom - 40);
    expect(onClose).not.toHaveBeenCalled();

    // The toolbar's empty space is outside the image too.
    await mouseAt("mousePressed", row.left + 3, row.top + row.height / 2);
    await mouseAt("mouseReleased", row.left + 3, row.top + row.height / 2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("hides the toolbar on zoom, brings it back on a mouse move, and remembers a pin", async () => {
    using _pin = freshToolbarPin();
    const preview = { images: [{ src: canvasImage(400, 300), name: "wide.png" }], index: 0 };
    const first = await render(<ExpandedImageDialog preview={preview} onClose={vi.fn()} />, {
      router: false,
    });
    const toolbar = page.getByRole("group", { name: "Image viewer" });
    const pin = page.getByRole("button", { name: "Keep toolbar shown" });
    await expect.element(pin).toHaveAttribute("aria-pressed", "false");
    await expect.element(toolbar).toHaveAttribute("data-state", "shown");

    await userEvent.keyboard("+");
    await expect.element(toolbar).toHaveAttribute("data-state", "hidden");
    const image = page.getByRole("region", { name: "wide.png, zoomable image" });
    const box = image.element().getBoundingClientRect();
    // The pointer left resting where the zoom happened; a real move brings the toolbar back.
    await vi.waitFor(
      async () => {
        await mouseAt("mouseMoved", box.left + 40, box.top + 60);
        await mouseAt("mouseMoved", box.left + 80, box.top + 90);
        expect(toolbar.element().getAttribute("data-state")).toBe("shown");
      },
      { timeout: 3000, interval: 100 },
    );

    await userEvent.click(pin);
    await expect.element(pin).toHaveAttribute("aria-pressed", "true");
    await expect.element(toolbar).toHaveAttribute("data-state", "pinned");
    expect(localStorage.getItem(VIEWER_TOOLBAR_PINNED_KEY)).toBe("true");
    await first.unmount();

    await using _second = await render(
      <ExpandedImageDialog preview={preview} onClose={vi.fn()} />,
      {
        router: false,
      },
    );
    const reopened = page.getByRole("group", { name: "Image viewer" });
    await expect.element(reopened).toHaveAttribute("data-state", "pinned");
    await userEvent.keyboard("+");
    await expect.element(reopened).toHaveAttribute("data-state", "pinned");
    await userEvent.click(page.getByRole("button", { name: "Keep toolbar shown" }));
    expect(localStorage.getItem(VIEWER_TOOLBAR_PINNED_KEY)).toBe("false");
  });

  it("Done on a sent image attaches the marked-up copy and closes, leaving the original", async () => {
    const src = canvasImage(200, 120);
    const onClose = vi.fn();
    const attached: Array<{ file: File; focus: boolean | undefined }> = [];
    const onAttachFile = vi.fn(
      async (readFile: () => Promise<File>, options?: { readonly focus?: boolean }) => {
        attached.push({ file: await readFile(), focus: options?.focus });
      },
    );
    const preview = { images: [{ src, name: "sent.png", mimeType: "image/png" }], index: 0 };
    await using _screen = await render(
      <ExpandedImageDialog preview={preview} onClose={onClose} onAttachFile={onAttachFile} />,
      { router: false },
    );

    await userEvent.click(page.getByRole("button", { name: "Draw on image" }));
    const overlay = page.getByRole("img", { name: "Draw on sent.png" });
    await expect.element(overlay).toBeVisible();
    const box = overlay.element().getBoundingClientRect();
    await mouseAt("mousePressed", box.left + 10, box.top + 20);
    await mouseAt("mouseMoved", box.left + 60, box.top + 20, true);
    await mouseAt("mouseReleased", box.left + 60, box.top + 20);
    await vi.waitFor(() =>
      expect(overlay.element().querySelectorAll(":scope > path").length).toBe(1),
    );
    await userEvent.click(page.getByRole("button", { name: "Done" }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(attached).toHaveLength(1));
    expect(attached[0]?.focus).toBe(true);
    expect(attached[0]?.file.type).toBe("image/png");
    const bitmap = await createImageBitmap(attached[0]!.file);
    expect([bitmap.width, bitmap.height]).toEqual([200, 120]);
    bitmap.close();
    expect(preview.images[0]?.src).toBe(src);
  });

  it("offers no drawing on a sent image when nothing can take the copy", async () => {
    await using _screen = await render(
      <ExpandedImageDialog
        preview={{ images: [{ src: canvasImage(40, 30), name: "sent.png" }], index: 0 }}
        onClose={vi.fn()}
      />,
      { router: false },
    );
    await expect.element(page.getByText("sent.png")).toBeVisible();
    expect(page.getByRole("button", { name: "Draw on image" }).query()).toBeNull();
  });
});
