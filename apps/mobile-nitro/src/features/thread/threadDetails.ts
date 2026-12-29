import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg } from "gt-i18n";

import { m } from "../../i18n/messages.ts";
import { composerSettingsAtom } from "../../state/threads.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment } from "../../state/server.ts";
import type { NavigationFilter } from "../../ui/NavigationBar.tsx";
import { copyText, showAlert } from "../../ui/uikit.ts";
import * as Actions from "../home/threadListActions.ts";
import { threadDetailsText } from "./threadDetails.logic.ts";

// Android's title opens this choice on a tap and the others on a long press; HybridNavigationBarItems.kt
// has the same id.
const DETAILS_ID = "thread-details";

type TitleMenu = {
  readonly items: ReadonlyArray<NavigationFilter>;
  readonly onSelect: (id: string) => void;
};

/** Fork: adds Thread details to the title's menu, or makes that the menu when it has none. */
export function withThreadDetails(menu: TitleMenu | undefined, show: () => void): TitleMenu {
  return {
    items: [
      ...(menu?.items ?? []),
      { id: DETAILS_ID, title: m(msg("Thread details")), group: "thread", on: false },
    ],
    onSelect: (id) => (id === DETAILS_ID ? show() : menu?.onSelect(id)),
  };
}

/** The whole thread name, which the header cuts short, and where and on what the thread runs. */
export async function showThreadDetails(input: {
  readonly thread: EnvironmentThreadShell;
  readonly projectTitle: string | undefined;
  readonly machine: string | undefined;
  readonly folder: string | null;
  readonly usage: string | null;
  readonly canRename: boolean;
}): Promise<void> {
  const { thread } = input;
  const { environmentId, id: threadId } = thread;
  const selection =
    appAtomRegistry.get(composerSettingsAtom({ environmentId, threadId })).modelSelection ??
    thread.modelSelection;
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  const provider = config?.providers.find(({ instanceId }) => instanceId === selection.instanceId);
  const model = provider?.models.find(({ slug }) => slug === selection.model);
  const copyTitle = { title: m(msg("Copy title")) };
  const rename = { title: m(msg({ context: "verb, thread action" })`Rename`) };
  const pressed = await showAlert(
    m(msg("Thread details")),
    threadDetailsText(thread.title, [
      [m(msg("Project")), input.projectTitle],
      [m(msg("Machine")), input.machine],
      [m(msg("Model")), model?.name ?? selection.model],
      [m(msg("Account")), provider && resolveProviderInstanceDisplayName(provider)],
      [m(msg("Usage limits")), input.usage],
      [m(msg("Branch")), thread.branch],
      [m(msg("Folder")), input.folder],
      [m(msg("Created")), formatRelativeTimeLabel(thread.createdAt, m)],
      [m(msg("Last activity")), formatRelativeTimeLabel(thread.updatedAt, m)],
    ]),
    [{ title: m(msg("Close")), style: "cancel" }, copyTitle, ...(input.canRename ? [rename] : [])],
  );
  if (pressed === 1) copyText(thread.title);
  else if (pressed === 2) await Actions.renameThread(thread);
}
