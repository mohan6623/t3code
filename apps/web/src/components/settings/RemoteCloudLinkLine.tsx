// Fork: T3 Connect status and its one action on a saved remote environment row,
// so an SSH host can be linked to this client's T3 Connect account from here.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { useAuth } from "@clerk/react";
import { findErrorTraceId } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  selectEnvironmentQueryData,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { resolveRelayClerkTokenOptions } from "~/cloud/publicConfig";
import {
  linkRemoteEnvironment,
  remoteCloudLinkState,
  unlinkRemoteEnvironment,
} from "~/cloud/remoteCloudLinkAtoms";
import {
  type RemoteCloudLinkAction,
  remoteCloudLinkAction,
  remoteCloudLinkStatusText,
  resolveRemoteCloudLinkStatus,
} from "~/cloud/remoteCloudLinkStatus";
import { relayEnvironmentDiscovery } from "~/state/relay";
import type { MessageResolver } from "~/i18n/messages";
import { useAtomCommand } from "~/state/use-atom-command";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { toastManager } from "../ui/toast";

const ACTION_LABELS: Record<RemoteCloudLinkAction, string> = {
  link: msg("Link to T3 Connect"),
  unlink: msg("Unlink"),
  "sign-in": msg("Sign in"),
};

function reportFailure(title: string, cause: unknown, m: MessageResolver) {
  const message = cause instanceof Error ? cause.message : String(cause);
  const traceId = findErrorTraceId(cause);
  console.error(`[t3-connect] ${title}`, { message, traceId, cause });
  toastManager.add({
    type: "error",
    title,
    description: traceId ? m(msg`${{ message }} Trace ID: ${{ traceId }}`) : message,
  });
}

interface RemoteCloudLinkLineProps {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** False when this client cannot run the link on that server, e.g. over a LAN route. */
  readonly linkable: boolean;
}

export function RemoteCloudLinkLine(props: RemoteCloudLinkLineProps) {
  const { getToken, isSignedIn, userId } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  return (
    <RemoteCloudLinkLineView
      {...props}
      account={{ isSignedIn, userId }}
      getClerkToken={() => getToken(resolveRelayClerkTokenOptions())}
      onSignIn={openAuthPrompt}
    />
  );
}

/** The line without Clerk, which a test cannot load. */
export function RemoteCloudLinkLineView({
  environmentId,
  label,
  linkable,
  account,
  getClerkToken,
  onSignIn,
}: RemoteCloudLinkLineProps & {
  readonly account: Pick<ReturnType<typeof useAuth>, "isSignedIn" | "userId">;
  readonly getClerkToken: () => Promise<string | null>;
  readonly onSignIn: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const stateAtom = remoteCloudLinkState({ environmentId, input: null });
  const linkState = selectEnvironmentQueryData(useAtomValue(stateAtom));
  const refreshState = useAtomRefresh(stateAtom);
  const link = useAtomCommand(linkRemoteEnvironment, { reportFailure: false });
  const unlink = useAtomCommand(unlinkRemoteEnvironment, { reportFailure: false });
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refresh, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState<"link" | "unlink" | null>(null);
  const status = resolveRemoteCloudLinkStatus({
    linkState,
    signedIn: account.isSignedIn,
    userId: account.userId,
  });
  const action = remoteCloudLinkAction(status, linkable);

  const run = async (kind: "link" | "unlink") => {
    setBusy(kind);
    try {
      const token = await settlePromise(getClerkToken);
      const clerkToken = token._tag === "Success" ? (token.value ?? null) : null;
      if (kind === "link" && clerkToken === null) {
        reportFailure(
          gt`Could not link to T3 Connect`,
          token._tag === "Failure"
            ? squashAtomCommandFailure(token)
            : new Error(gt`Sign in to T3 Connect first.`),
          m,
        );
        return;
      }
      // Linking runs on that server, and may first install its relay client.
      const result =
        kind === "link" && clerkToken !== null
          ? await link({ environmentId, input: { clerkToken } })
          : await unlink({ environmentId, input: { clerkToken } });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          reportFailure(
            kind === "link"
              ? gt`Could not link to T3 Connect`
              : gt`Could not unlink from T3 Connect`,
            squashAtomCommandFailure(result),
            m,
          );
        }
        return;
      }
      toastManager.add({
        type: "success",
        title: kind === "link" ? gt`T3 Connect linked` : gt`T3 Connect unlinked`,
        description:
          kind === "link"
            ? gt`${{ name: label }} is available to your other devices through T3 Connect.`
            : gt`${{ name: label }} is no longer available through T3 Connect.`,
      });
      void refreshRelayEnvironments();
    } finally {
      refreshState();
      setBusy(null);
    }
  };

  const onAction = () => {
    if (action === "sign-in") onSignIn();
    else if (action !== null) void run(action);
  };

  return (
    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">
        T3 Connect:{" "}
        <span className={status.kind === "linked" && status.unreachable ? "text-destructive" : ""}>
          {busy === "link"
            ? gt`Linking…`
            : busy === "unlink"
              ? gt`Unlinking…`
              : remoteCloudLinkStatusText(status, m)}
        </span>
      </span>
      {action !== null && busy === null ? (
        <>
          <span aria-hidden className="shrink-0">
            ·
          </span>
          <button
            type="button"
            onClick={onAction}
            aria-label={`${m(ACTION_LABELS[action])}: ${label}`}
            className="shrink-0 rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {m(ACTION_LABELS[action])}
          </button>
        </>
      ) : null}
      {status.kind === "not-linked" && !linkable ? (
        <span className="min-w-0 truncate">
          <T>· run `t3 connect link` on the host</T>
        </span>
      ) : null}
    </div>
  );
}
