import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts/environmentHttp";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

import {
  linkRemoteEnvironment,
  remoteCloudLinkState,
  unlinkRemoteEnvironment,
} from "../../cloud/remoteCloudLinkAtoms";
import { toastManager } from "../ui/toast";
import { RemoteCloudLinkLineView } from "./RemoteCloudLinkLine";

const ENVIRONMENT_ID = EnvironmentId.make("remote-1");
const NOT_LINKED: EnvironmentCloudLinkStateResult = {
  linked: false,
  cloudUserId: null,
  relayUrl: null,
  relayIssuer: null,
  publishAgentActivity: false,
};

function line(
  linkState: EnvironmentCloudLinkStateResult,
  { signedIn = true, linkable = true, onSignIn = () => {} } = {},
) {
  const state = remoteCloudLinkState({ environmentId: ENVIRONMENT_ID, input: null });
  return (
    <RegistryProvider initialValues={[[state, AsyncResult.success(linkState)]]}>
      <RemoteCloudLinkLineView
        environmentId={ENVIRONMENT_ID}
        label="cursor-vm"
        linkable={linkable}
        account={
          signedIn ? { isSignedIn: true, userId: "user-1" } : { isSignedIn: false, userId: null }
        }
        getClerkToken={async () => "clerk-token"}
        onSignIn={onSignIn}
      />
    </RegistryProvider>
  );
}

/** The commands' requests, answered with success instead of reaching a server. */
function answerCommands() {
  const stack = new DisposableStack();
  const link = stack.use(vi.spyOn(linkRemoteEnvironment, "run").mockReturnValue(Effect.undefined));
  const unlink = stack.use(vi.spyOn(unlinkRemoteEnvironment, "run").mockReturnValue(Effect.void));
  const inputs = (command: typeof link | typeof unlink) =>
    command.mock.calls.map(([, input]) => input);
  return {
    linked: () => inputs(link),
    unlinked: () => inputs(unlink),
    [Symbol.dispose]: () => stack.dispose(),
  };
}

const request = { environmentId: ENVIRONMENT_ID, input: { clerkToken: "clerk-token" } };

describe("RemoteCloudLinkLine", () => {
  it("links the remote environment with this client's T3 Connect token", async () => {
    using commands = answerCommands();
    using toast = vi.spyOn(toastManager, "add");
    await using screen = await render(line(NOT_LINKED));
    await expect.element(screen.getByText("Signed in, not linked")).toBeVisible();

    await screen.getByRole("button", { name: "Link to T3 Connect: cursor-vm" }).click();

    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "success", title: "T3 Connect linked" }),
      ),
    );
    expect(commands.linked()).toEqual([request]);
    expect(commands.unlinked()).toEqual([]);
  });

  it("unlinks a linked environment", async () => {
    using commands = answerCommands();
    await using screen = await render(
      line({ ...NOT_LINKED, linked: true, cloudUserId: "user-1", managedTunnelActive: true }),
    );
    await expect.element(screen.getByText("Linked", { exact: true })).toBeVisible();

    await screen.getByRole("button", { name: "Unlink: cursor-vm" }).click();

    await vi.waitFor(() => expect(commands.unlinked()).toEqual([request]));
    expect(commands.linked()).toEqual([]);
  });

  it("opens T3 Connect sign-in when this client is signed out", async () => {
    using commands = answerCommands();
    const onSignIn = vi.fn();
    await using screen = await render(line(NOT_LINKED, { signedIn: false, onSignIn }));
    await expect.element(screen.getByText("Signed out")).toBeVisible();

    await screen.getByRole("button", { name: "Sign in: cursor-vm" }).click();

    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(commands.linked()).toEqual([]);
  });

  it("names the host command when the route cannot link from here", async () => {
    await using screen = await render(line(NOT_LINKED, { linkable: false }));
    await expect.element(screen.getByText("· run `t3 connect link` on the host")).toBeVisible();
    expect(screen.container.querySelector("button")).toBeNull();
  });
});
