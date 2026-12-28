import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { previewPdfAssetUrl } from "@t3tools/shared/preview";
import { msg } from "gt-i18n";
import { useState } from "react";
import { Platform } from "nitro-ui-core";
import { Text, View } from "nitro-ui-renderer";
import { WebView } from "../../ui/WebView.tsx";

import { useMessages } from "../../i18n/messages.ts";
import { useThreadServerBrowserTabs } from "../../state/preview.ts";
import { environmentSession } from "../../state/server.ts";
import { FloatingPlayer } from "../../ui/FloatingPlayer.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { browserTabTitle } from "./browserTabs.ts";
import { PreviewStream } from "./PreviewStream.tsx";
import { useAppForeground, useIsFocused } from "../../lib/screenState.ts";

const PLAYER_LONG_SIDE = 184;
// Fork: Android's player is laid out large and drawn smaller, so it stays sharp when pinched open.
const ANDROID_LONG_SIDE = 360;
const LONG_SIDE = Platform.OS === "android" ? ANDROID_LONG_SIDE : PLAYER_LONG_SIDE;

/**
 * apps/mobile's ThreadBrowserFloat: when the agent reveals a browser tab, a small live player of
 * it floats over the thread; tapping it opens the browser, the x dismisses it. Fork: on Android it
 * moves, resizes and tucks away like the phone's own picture in picture.
 */
const FAKE = {
  tabId: "fake",
  navStatus: { _tag: "Success", url: "https://example.invalid", title: "FAKE PAGE" },
} as unknown as PreviewSessionSnapshot;
const PAGE = `<!doctype html><meta name=viewport content="width=device-width"><body style="margin:0;font:18px sans-serif;background:#fff"><div style="background:#1d4ed8;color:#fff;padding:12px">Example page</div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;padding:8px">${["#f87171", "#fbbf24", "#34d399", "#60a5fa", "#a78bfa", "#f472b6"].map((c) => `<div style="height:60px;background:${c}">Tile</div>`).join("")}</div></body>`;
export function ThreadBrowserFloat(props: Parameters<typeof RealThreadBrowserFloat>[0]) {
  const [shown, setShown] = useState(true);
  const [opens, setOpens] = useState(0);
  const focused = useIsFocused();
  return (
    <>
      <View layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} isUserInteractionEnabled={false}>
        <Text fontSize={8} color="#888888" layout={{ position: "absolute", top: 150, left: 8 }}>{`opens=${opens} shown=${shown}`}</Text>
      </View>
      {shown && focused ? (
        <FloatingBrowserPlayer {...props} tab={FAKE} live onOpen={() => setOpens(opens + 1)} onClose={() => setShown(false)} />
      ) : null}
    </>
  );
}
export function RealThreadBrowserFloat(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** Whether the environment serves browser tabs. */
  readonly enabled: boolean;
  readonly onOpen: (tabId: string) => void;
}) {
  // Read here rather than by the thread screen, so a list read re-renders only the float.
  const { tabs, loaded } = useThreadServerBrowserTabs(props);
  const [tabId, setTabId] = useState<string | null>(null);
  // The reveal requests already seen, so only a tab revealed after the first list pops the player.
  const [seen, setSeen] = useState<{
    readonly tabs: ReadonlyArray<PreviewSessionSnapshot>;
    readonly reveals: ReadonlyMap<string, string | undefined>;
  } | null>(null);
  if (loaded && seen?.tabs !== tabs) {
    setSeen({ tabs, reveals: new Map(tabs.map((tab) => [tab.tabId, tab.revealRequest?.id])) });
    const previous = seen?.reveals;
    const opened =
      previous === undefined
        ? undefined
        : tabs.findLast(
            (tab) =>
              tab.reveal === true &&
              (tab.revealRequest
                ? previous.get(tab.tabId) !== tab.revealRequest.id
                : !previous.has(tab.tabId)),
          );
    if (opened !== undefined) setTabId(opened.tabId);
  }
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const tab = tabs.find((entry) => entry.tabId === tabId) ?? null;
  if (!tab || !focused) return null;
  return (
    <FloatingBrowserPlayer
      environmentId={props.environmentId}
      threadId={props.threadId}
      tab={tab}
      live={foreground}
      onOpen={() => {
        setTabId(null);
        props.onOpen(tab.tabId);
      }}
      onClose={() => setTabId(null)}
    />
  );
}

function FloatingBrowserPlayer(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tab: PreviewSessionSnapshot;
  readonly live: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("top", "left", "right");
  const prepared = useAtomValue(
    environmentSession.preparedConnectionValueAtom(props.environmentId),
  );
  const httpBaseUrl = prepared._tag === "Some" ? prepared.value.httpBaseUrl : null;
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const aspect = Math.min(Math.max(viewport ? viewport.width / viewport.height : 16 / 10, 0.5), 2);
  const width = aspect >= 1 ? LONG_SIDE : Math.round(LONG_SIDE * aspect);
  const height = Math.round(width / aspect);
  const stream = (
    <Pressable
      onPress={props.onOpen}
      accessibilityTitle={browserTabTitle(props.tab, m)}
      layout={{ flex: 1 }}
    >
      <View layout={{ flex: 1 }} isUserInteractionEnabled={false}>
        {props.tab === FAKE ? <WebView source={{ html: PAGE }} layout={{ flex: 1 }} nested scrollEnabled={false} /> : <PreviewStream
          environmentId={props.environmentId}
          threadId={props.threadId}
          tabId={props.tab.tabId}
          pdfUri={
            props.tab.navStatus._tag === "Success"
              ? previewPdfAssetUrl(props.tab.navStatus.url, httpBaseUrl)
              : null
          }
          interactive={false}
          background={theme.sheet}
          compact
          paused={!props.live}
          onViewport={setViewport}
          onGone={props.onClose}
        />}
      </View>
    </Pressable>
  );
  const closeMark = (
    <View
      layout={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}
      style={{ background: "rgba(0,0,0,0.55)", cornerRadius: 12 }}
    >
      <Icon name="xmark" size={11} color="#ffffff" />
    </View>
  );
  if (Platform.OS === "android") {
    return (
      <FloatingPlayer
        insets={insets}
        rimColor={theme.border}
        onOpen={props.onOpen}
        onClose={props.onClose}
      >
        <View
          layout={{ position: "absolute", top: 0, left: 0, width, height }}
          style={{ background: theme.sheet }}
        >
          {stream}
        </View>
        <Pressable
          onPress={props.onClose}
          accessibilityTitle={m(msg("Close"))}
          layout={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 40,
            height: 40,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {closeMark}
        </Pressable>
      </FloatingPlayer>
    );
  }
  return (
    <View
      layout={{
        position: "absolute",
        top: insets.top + 8,
        right: insets.right + 12,
        width,
        height,
        overflow: "hidden",
        borderWidth: 1,
      }}
      style={{
        background: theme.sheet,
        borderColor: theme.border,
        cornerRadius: 16,
      }}
    >
      {stream}
      <Pressable
        onPress={props.onClose}
        accessibilityTitle={m(msg("Close"))}
        layout={{ position: "absolute", top: 6, right: 6 }}
      >
        {closeMark}
      </Pressable>
    </View>
  );
}
