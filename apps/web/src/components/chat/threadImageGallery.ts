// Fork: the image viewer steps through every image in the thread, not only the clicked group.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { resolveMediaSource } from "@t3tools/client-runtime/media-source";
import {
  resolveViewedImageAsset,
  workEntriesViewedImagePaths,
} from "@t3tools/client-runtime/work-log/presentation";
import { extractMarkdownImages } from "@t3tools/shared/markdownLinks";

import type { TimelineEntry } from "../../session-logic";
import { type ChatImageAttachment, isImageAttachment } from "../../types";
import { resolveProtocolRelativeMediaUrl } from "../media/mediaContent";
import { assetMediaActionsSource } from "./ChatMarkdownMedia";
import {
  attachmentGalleryKey,
  type ExpandedImageItem,
  type ExpandedImagePreview,
} from "./ExpandedImagePreview";
import { resolveExternalWebLinkHost } from "./externalLinkContextMenu";

/** The same image opened from different places shares one key. */
export function expandedImageGalleryKey(item: ExpandedImageItem): string | null {
  if (item.galleryKey) return item.galleryKey;
  const asset = item.actionsSource?.asset;
  return asset ? JSON.stringify(asset.resource) : item.src;
}

export interface ThreadImageGalleryContext {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | undefined;
  readonly workspaceRoot: string | undefined;
  readonly markdownCwd: string | undefined;
}

function attachmentItem(
  attachment: ChatImageAttachment,
  environmentId: EnvironmentId,
): ExpandedImageItem {
  const previewUrl = attachment.previewUrl;
  // Server URLs are signed and expire; the viewer mints a fresh one when it shows the image.
  const localUrl =
    previewUrl?.startsWith("blob:") || previewUrl?.startsWith("data:") ? previewUrl : null;
  return {
    src: localUrl,
    name: attachment.name,
    mimeType: attachment.mimeType,
    galleryKey: attachmentGalleryKey(attachment.id),
    ...(localUrl === null
      ? {
          actionsSource: {
            kind: "image",
            name: attachment.name,
            src: null,
            asset: {
              environmentId,
              resource: { _tag: "attachment", attachmentId: attachment.id },
            },
          },
        }
      : {}),
  };
}

function markdownItem(
  image: { readonly src: string; readonly alt: string },
  context: ThreadImageGalleryContext,
): ExpandedImageItem | null {
  const media = resolveMediaSource(image.src, {
    threadId: context.threadId,
    workspaceRoot: context.markdownCwd,
    imageEmbed: true,
  });
  if (media === null || media.kind !== "image") return null;
  const name = image.alt.trim() || media.name;
  if (media.access === "direct") {
    const src = resolveProtocolRelativeMediaUrl(media.uri);
    return {
      src,
      name,
      ...(resolveExternalWebLinkHost(media.uri) !== null ? { originalUrl: media.uri } : {}),
      actionsSource: {
        kind: "image",
        name,
        src,
        ...(media.reference ? { reference: media.reference } : {}),
      },
    };
  }
  if (media.access === "unavailable") return null;
  return {
    src: null,
    name,
    ...(media.srcFragment ? { srcFragment: media.srcFragment } : {}),
    actionsSource: assetMediaActionsSource({
      environmentId: context.environmentId,
      resource: media.resource,
      kind: "image",
      name,
      src: null,
      workspaceRoot: context.markdownCwd,
    }),
  };
}

function viewedImageItems(
  entry: Extract<TimelineEntry, { kind: "work" }>,
  context: ThreadImageGalleryContext,
): ExpandedImageItem[] {
  const { threadId } = context;
  if (threadId === undefined) return [];
  return workEntriesViewedImagePaths([entry.entry]).flatMap((path) => {
    const asset = resolveViewedImageAsset(path, {
      threadId,
      workspaceRoot: context.workspaceRoot,
    });
    if (asset === null) return [];
    const name = asset.alt.trim() || "image";
    return [
      {
        src: null,
        name,
        ...(asset.srcFragment ? { srcFragment: asset.srcFragment } : {}),
        actionsSource: assetMediaActionsSource({
          environmentId: context.environmentId,
          resource: asset.resource,
          kind: "image",
          name,
          src: null,
          workspaceRoot: context.workspaceRoot,
        }),
      },
    ];
  });
}

/** Every image the thread shows, oldest first, without resolving any URL. */
export function threadGalleryImages(
  entries: ReadonlyArray<TimelineEntry>,
  context: ThreadImageGalleryContext,
): ExpandedImageItem[] {
  const images: ExpandedImageItem[] = [];
  for (const entry of entries) {
    if (entry.kind === "work") {
      images.push(...viewedImageItems(entry, context));
      continue;
    }
    if (entry.kind !== "message" || entry.message.role === "system") continue;
    for (const attachment of entry.message.attachments ?? []) {
      if (isImageAttachment(attachment)) {
        images.push(attachmentItem(attachment, context.environmentId));
      }
    }
    for (const image of extractMarkdownImages(entry.message.text)) {
      const item = markdownItem(image, context);
      if (item) images.push(item);
    }
  }
  return images;
}

/**
 * Puts the clicked group where its selected image sits in the thread, keeping the group's own
 * items (they carry snapshot and edit actions) and dropping the thread's copies of them.
 */
export function widenToThreadGallery(
  thread: ReadonlyArray<ExpandedImageItem>,
  preview: ExpandedImagePreview,
): ExpandedImagePreview {
  const selected = preview.images[preview.index];
  if (!selected || selected.type === "video") return preview;
  const selectedKey = expandedImageGalleryKey(selected);
  const at =
    selectedKey === null
      ? -1
      : thread.findIndex((item) => expandedImageGalleryKey(item) === selectedKey);
  if (at < 0) return preview;
  const groupKeys = new Set(preview.images.map(expandedImageGalleryKey));
  const outsideGroup = (item: ExpandedImageItem) => !groupKeys.has(expandedImageGalleryKey(item));
  const before = thread.slice(0, at).filter(outsideGroup);
  const after = thread.slice(at).filter(outsideGroup);
  return {
    images: [...before, ...preview.images, ...after],
    index: before.length + preview.index,
  };
}
