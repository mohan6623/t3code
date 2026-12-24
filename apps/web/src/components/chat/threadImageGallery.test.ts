import { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { classifyMarkdownImageSource } from "@t3tools/shared/markdownLinks";
import { describe, expect, it } from "vite-plus/test";

import type { TimelineEntry } from "../../session-logic";
import type { ChatMessage } from "../../types";
import { buildExpandedImagePreview, type ExpandedImageItem } from "./ExpandedImagePreview";
import {
  expandedImageGalleryKey,
  threadGalleryImages,
  widenToThreadGallery,
} from "./threadImageGallery";

const environmentId = EnvironmentId.make("local");
const threadId = ThreadId.make("thread");
const context = {
  environmentId,
  threadId,
  workspaceRoot: "/repo",
  markdownCwd: "/repo",
};

function message(
  id: string,
  role: ChatMessage["role"],
  text: string,
  attachments?: ChatMessage["attachments"],
): TimelineEntry {
  return {
    id,
    kind: "message",
    createdAt: "2026-12-13T00:00:00.000Z",
    message: {
      id: MessageId.make(id),
      role,
      text,
      runId: null,
      streaming: false,
      createdAt: "2026-12-13T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
      ...(attachments ? { attachments } : {}),
    },
  };
}

function image(id: string, previewUrl: string) {
  return {
    type: "image" as const,
    id,
    name: `${id}.png`,
    mimeType: "image/png",
    sizeBytes: 1,
    previewUrl,
  };
}

const entries: TimelineEntry[] = [
  message("user-1", "user", "Look at these", [
    image("a", "https://host/api/assets/a?sig=1"),
    image("b", "blob:local-b"),
  ]),
  message(
    "assistant-1",
    "assistant",
    "Here: ![chart](https://example.com/chart.png)\n\n`![no](skip.png)`",
  ),
  {
    id: "work-1",
    kind: "work",
    createdAt: "2026-12-13T00:00:01.000Z",
    entry: {
      id: "work-1",
      createdAt: "2026-12-13T00:00:01.000Z",
      label: "Read",
      tone: "tool",
      viewedImagePath: "/repo/shots/viewed.png",
    },
  },
  message("assistant-2", "assistant", "Saved ![after](./out/after.png)"),
  message("user-2", "user", "", [image("c", "https://host/api/assets/c?sig=2")]),
];

const keys = (images: ReadonlyArray<ExpandedImageItem>) => images.map(expandedImageGalleryKey);

describe("threadGalleryImages", () => {
  it("lists every shown image oldest first, without minting URLs", () => {
    const images = threadGalleryImages(entries, context);
    expect(images.map((item) => item.name)).toEqual([
      "a.png",
      "b.png",
      "chart",
      "viewed.png",
      "after",
      "c.png",
    ]);
    // A signed server URL expires, so the viewer resolves the attachment when it shows it.
    expect(images[0]).toMatchObject({
      src: null,
      actionsSource: { asset: { resource: { _tag: "attachment", attachmentId: "a" } } },
    });
    expect(images[1]?.src).toBe("blob:local-b");
    expect(images[2]?.src).toBe("https://example.com/chart.png");
    expect(images[3]?.actionsSource?.asset?.resource).toMatchObject({
      _tag: "media-file",
      path: "/repo/shots/viewed.png",
    });
    // The same resource the inline image asks for, so the two share a gallery key.
    const inline = classifyMarkdownImageSource("./out/after.png", "/repo");
    expect(images[4]?.actionsSource?.asset?.resource).toEqual({
      _tag: "media-file",
      threadId,
      path: inline._tag === "WorkspaceFile" ? inline.path : null,
      hostOnly: true,
    });
  });
});

describe("widenToThreadGallery", () => {
  const thread = threadGalleryImages(entries, context);

  it("starts at the clicked image and keeps the clicked group's own items", () => {
    const userImages = [image("a", "https://host/a-fresh"), image("b", "blob:local-b")];
    const group = buildExpandedImagePreview(userImages, "b");
    expect(group).not.toBeNull();
    const widened = widenToThreadGallery(thread, group!);

    expect(widened.index).toBe(1);
    expect(widened.images).toHaveLength(6);
    expect(widened.images[0]).toBe(group!.images[0]);
    expect(widened.images[1]).toBe(group!.images[1]);
    expect(keys(widened.images.slice(2))).toEqual(keys(thread.slice(2)));
  });

  it("places a later single image after everything before it", () => {
    const clicked = { ...thread[4]!, src: "https://host/api/assets/after?sig=3" };
    const widened = widenToThreadGallery(thread, { images: [clicked], index: 0 });

    expect(widened.index).toBe(4);
    expect(widened.images[4]).toBe(clicked);
    expect(widened.images).toHaveLength(6);
  });

  it("leaves an image the thread does not show, like a draft, as its own group", () => {
    const draft = {
      images: [{ src: "blob:draft", name: "draft.png", galleryKey: "attachment:draft" }],
      index: 0,
    };
    expect(widenToThreadGallery(thread, draft)).toBe(draft);
  });

  it("leaves a video alone", () => {
    const video = {
      images: [{ src: "https://example.com/chart.png", name: "clip", type: "video" as const }],
      index: 0,
    };
    expect(widenToThreadGallery(thread, video)).toBe(video);
  });
});
