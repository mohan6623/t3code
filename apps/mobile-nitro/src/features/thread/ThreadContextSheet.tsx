import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  contextCategories,
  type ContextCategory,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { T3UIKit } from "app-t3uikit";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { Platform } from "nitro-ui-core";
import {
  renderRoot,
  ScrollView,
  ScrollViewContent,
  Text,
  View,
  ViewController,
} from "nitro-ui-renderer";

import { m as mNow, useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { useThreadRunControls } from "../../state/threadRun.ts";
import { environmentThreadDetails, sendMessage } from "../../state/threads.ts";
import { Button } from "../../ui/Button.tsx";
import { useTheme } from "../../ui/theme.ts";
import { showAlert } from "../../ui/uikit.ts";
import { useThreadPicks } from "../modelPicker/ModelPicker.tsx";
import {
  formatContextShare,
  threadContextLeft,
  threadContextWindow,
} from "./threadContext.logic.ts";

const sheetThreadAtom = Atom.make<ScopedThreadRef | null>(null).pipe(Atom.keepAlive);
let sheet: ViewController | undefined;
let native: T3UIKit | undefined;
const uikit = () => (native ??= new T3UIKit());

const NO_CONTEXT = Atom.make(null);

/** Fork: the percentage of the context window left, for the header's circle; Android only. */
export function useThreadContextLeft(ref: ScopedThreadRef): number | null {
  return useAtomValue(
    Platform.OS === "android"
      ? environmentThreadDetails.structureValueAtom(ref, threadContextLeft)
      : NO_CONTEXT,
  );
}

/** Web's context popover as a sheet: what fills the context, and Compact. */
export function openThreadContextSheet(ref: ScopedThreadRef): void {
  const usage = appAtomRegistry.get(
    environmentThreadDetails.structureValueAtom(ref, threadContextWindow),
  );
  if (usage === null) return;
  appAtomRegistry.set(sheetThreadAtom, ref);
  if (sheet === undefined) {
    sheet = new ViewController();
    renderRoot(
      <RegistryContext.Provider value={appAtomRegistry}>
        <SheetHost />
      </RegistryContext.Provider>,
      sheet,
    );
  }
  uikit().presentSheet(
    sheet,
    mNow(msg("Context window")),
    "",
    false,
    () => {},
    () => {
      if (appAtomRegistry.get(sheetThreadAtom) === ref) appAtomRegistry.set(sheetThreadAtom, null);
    },
    undefined,
    sheetHeight(usage),
  );
}

const ROW = 28;
const GAP = 12;
const SUMMARY = 28;
const BAR = 8;
const NOTE = 36;
const BUTTON = 44;

// The native sheet is sized before the content lays out, so every part has a set height.
function sheetHeight(usage: ContextWindowSnapshot): number {
  const rows = (contextCategories(usage)?.length ?? 0) * ROW;
  const facts = contextFacts(usage).length * ROW;
  const parts = [SUMMARY, BAR, rows, facts, NOTE, BUTTON].filter((height) => height > 0);
  return parts.reduce((sum, height) => sum + height, 0) + parts.length * GAP;
}

/** The auto-compact limit beside the model's own window, when they differ. */
function contextFacts(usage: ContextWindowSnapshot) {
  const { limitTokens, maxTokens } = usage;
  return limitTokens !== null && maxTokens != null && limitTokens < maxTokens
    ? [
        { label: msg("Auto-compacts at"), tokens: limitTokens },
        { label: msg("Model window"), tokens: maxTokens },
      ]
    : [];
}

const CATEGORY_LABEL = {
  systemPrompt: msg("System prompt"),
  tools: msg("Built-in tools"),
  mcp: msg("MCP tools"),
  rules: msg("Rules and memory"),
  skills: msg("Skills"),
  subagents: msg("Subagents"),
  conversation: msg("Conversation"),
} satisfies Record<ContextCategory, string>;

// Web's --context-* colors.
const CATEGORY_COLOR = {
  light: {
    systemPrompt: "#257de0",
    tools: "#f47230",
    mcp: "#00b894",
    rules: "#f2a600",
    skills: "#ee7fac",
    subagents: "#008a17",
    conversation: "#6a4ce2",
  },
  dark: {
    systemPrompt: "#338ced",
    tools: "#e76624",
    mcp: "#00a888",
    rules: "#d28e05",
    skills: "#e24d8b",
    subagents: "#0aac23",
    conversation: "#9887ef",
  },
} satisfies Record<"light" | "dark", Record<ContextCategory, string>>;

function SheetHost() {
  const ref = useAtomValue(sheetThreadAtom);
  return ref === null ? null : <SheetContent key={ref.threadId} threadRef={ref} />;
}

function SheetContent(props: { readonly threadRef: ScopedThreadRef }) {
  const { threadRef } = props;
  const theme = useTheme();
  const m = useMessages();
  const locale = useFormattingLocale();
  const usage = useAtomValue(
    environmentThreadDetails.structureValueAtom(threadRef, threadContextWindow),
  );
  const compact = useCompactThread(threadRef);
  if (usage === null) return null;
  const colors = CATEGORY_COLOR[theme.appearance];
  const categories = contextCategories(usage);
  const segments = categories ?? [
    { kind: "conversation" as const, tokens: Math.max(1, usage.usedTokens) },
  ];
  const limit = usage.limitTokens;
  const used = formatTokens(usage.usedTokens, locale);
  const facts = contextFacts(usage);
  return (
    <ScrollView layout={{ flex: 1 }} isNestedScrollingEnabled>
      <ScrollViewContent
        layout={{ gap: GAP, paddingLeft: 16, paddingRight: 16, paddingBottom: GAP }}
      >
        <View layout={{ height: SUMMARY, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text
            fontSize={20}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            layout={{ flex: 1 }}
          >
            {usage.remainingPercentage === null
              ? used
              : m(msg`${{ remaining: Math.round(usage.remainingPercentage) }}% left`)}
          </Text>
          {limit === null ? null : (
            <Text fontSize={14} color={theme.secondary} numberOfLines={1}>
              {`${used} / ${formatTokens(limit, locale)}`}
            </Text>
          )}
        </View>
        <View
          layout={{ height: BAR, flexDirection: "row", gap: 1, overflow: "hidden" }}
          style={{ background: theme.subtleStrong, cornerRadius: BAR / 2 }}
        >
          {segments.map(({ kind, tokens }) => (
            <View
              key={kind}
              layout={{ flex: tokens, minWidth: 2, height: BAR }}
              style={{ background: colors[kind] }}
            />
          ))}
          <View layout={{ flex: usage.remainingTokens ?? 0, height: BAR }} />
        </View>
        {categories === null ? null : (
          <View>
            {categories.map(({ kind, tokens }) => (
              <SheetRow
                key={kind}
                color={colors[kind]}
                label={m(CATEGORY_LABEL[kind])}
                value={formatTokens(tokens, locale)}
                share={formatContextShare(tokens, limit)}
              />
            ))}
          </View>
        )}
        {facts.length === 0 ? null : (
          <View>
            {facts.map((fact) => (
              <SheetRow
                key={fact.label}
                label={m(fact.label)}
                value={formatTokens(fact.tokens, locale)}
              />
            ))}
          </View>
        )}
        {compact.reason === null && usage.compactsAutomatically !== true ? null : (
          <Text fontSize={13} color={theme.secondary} numberOfLines={2}>
            {compact.reason ?? m(msg("Context compacts automatically when needed."))}
          </Text>
        )}
        <Button
          label={m(msg("Compact context"))}
          icon="arrow.down.right.and.arrow.up.left"
          fullWidth
          disabled={compact.reason !== null}
          onPress={() => {
            uikit().dismissSheet();
            void compact.run();
          }}
        />
      </ScrollViewContent>
    </ScrollView>
  );
}

function SheetRow(props: {
  readonly color?: string;
  readonly label: string;
  readonly value: string;
  readonly share?: string | null;
}) {
  const theme = useTheme();
  return (
    <View layout={{ height: ROW, flexDirection: "row", alignItems: "center", gap: 8 }}>
      {props.color === undefined ? null : (
        <View
          layout={{ width: 10, height: 10 }}
          style={{ background: props.color, cornerRadius: 3 }}
        />
      )}
      <Text fontSize={15} color={theme.secondary} numberOfLines={1} layout={{ flex: 1 }}>
        {props.label}
      </Text>
      <Text fontSize={15} color={theme.foreground} numberOfLines={1}>
        {props.value}
      </Text>
      {props.share == null ? null : (
        <Text
          fontSize={13}
          color={theme.secondary}
          numberOfLines={1}
          textAlign="end"
          layout={{ width: 44 }}
        >
          {props.share}
        </Text>
      )}
    </View>
  );
}

/** Web's Compact context button: `/compact` sent on its own, and why it cannot be right now. */
function useCompactThread(ref: ScopedThreadRef) {
  const m = useMessages();
  const { config, selection } = useThreadPicks(ref);
  const controls = useThreadRunControls(ref);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const canOperate = useEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);
  const supported =
    config?.providers
      .find(({ instanceId }) => instanceId === selection?.instanceId)
      ?.slashCommands.some(({ name }) => name === "compact") ?? false;
  const waiting =
    controls.busy ||
    controls.queuedCount > 0 ||
    (requests?.approvals.length ?? 0) > 0 ||
    (requests?.userInputs.length ?? 0) > 0;
  const reason = !canOperate
    ? m(msg("This connection cannot change threads."))
    : !supported
      ? m(msg("Compaction is unavailable for this provider"))
      : waiting
        ? m(msg("Compacting is unavailable right now"))
        : null;
  return {
    reason,
    run: async () => {
      const result = await sendMessage({ ...ref, text: "/compact", modelSelection: selection });
      if (result !== null && result._tag !== "Failure") return;
      void showAlert(
        mNow(msg("Failed to compact context.")),
        result === null
          ? mNow(msg("Try again in a moment."))
          : atomCommandFailureMessage(result, mNow),
      );
    },
  };
}
