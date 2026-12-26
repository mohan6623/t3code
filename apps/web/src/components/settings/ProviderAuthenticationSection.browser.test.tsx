import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthState } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

import { serverEnvironment } from "../../state/server";
import { ProviderAuthenticationSection } from "./ProviderAuthenticationSection";
import ProviderAuthTerminal from "./ProviderAuthTerminal";

const environmentId = EnvironmentId.make("remote-vm");
const instanceId = ProviderInstanceId.make("claudeAgent_maxx");
const signInUrl =
  "https://claude.com/cai/oauth/authorize?code=true&client_id=test-client&state=test-only";

function claudeProvider(auth: ServerProvider["auth"]): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
    installed: true,
    enabled: true,
    version: "2.1.312",
    status: auth.status === "authenticated" ? "ready" : "error",
    auth: { ...auth, canLogout: true },
    checkedAt: "2026-10-28T00:00:00.000Z",
    models: [],
    skills: [],
    slashCommands: [],
    setup: { canAuthenticate: true, canInstall: false },
  };
}

const signedOutState: ProviderAuthState = {
  instanceId,
  phase: "idle",
  flowId: null,
  authorizationUrl: null,
  expiresAt: null,
  message: null,
  methods: [
    { id: "claude-subscription", name: "Claude subscription", description: null, type: "terminal" },
  ],
};

const terminalOutput =
  "Opening browser to sign in…\r\nIf the browser didn't open, visit: " +
  `\u001b]8;;${signInUrl}\u0007${signInUrl}\u001b]8;;\u0007\r\nPaste code here if prompted > `;

function section(provider: ServerProvider, hasSavedClaudeToken?: boolean) {
  const auth = serverEnvironment.providerAuthState({ environmentId, input: { instanceId } });
  return (
    <RegistryProvider initialValues={[[auth, AsyncResult.success(signedOutState)]]}>
      <ProviderAuthenticationSection
        environmentId={environmentId}
        environmentLabel="Cursor VM"
        instanceId={instanceId}
        provider={provider}
        readOnly={false}
        hasSavedClaudeToken={hasSavedClaudeToken}
      />
    </RegistryProvider>
  );
}

const watchSignIn = () =>
  vi
    .spyOn(serverEnvironment.startProviderAuth, "run")
    .mockReturnValue(Effect.succeed(signedOutState));

const signedOut = claudeProvider({ status: "unauthenticated" });
const token = claudeProvider({
  status: "authenticated",
  type: "oauthToken",
  label: "Claude token",
});
const subscription = claudeProvider({
  status: "authenticated",
  type: "max",
  label: "Claude Max Subscription",
});

// Fork: the Claude account row and its sign-in terminal.
describe("Claude account", () => {
  it("offers a subscription sign-in to a signed-out instance", async () => {
    using start = watchSignIn();
    await using screen = await render(section(signedOut));
    await expect.element(screen.getByText("Signed out.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign out" }).query()).toBeNull();
    await screen.getByRole("button", { name: "Sign in with Claude subscription" }).click();
    expect(start.mock.calls.map(([, input]) => input)).toEqual([
      { environmentId, input: { instanceId, callbackMode: "client" } },
    ]);
  });

  it("offers a subscription sign-in instead of sign-out to a token instance", async () => {
    await using screen = await render(section(token));
    await expect
      .element(screen.getByText("Using a token. MCP connectors and usage are off."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Sign in with Claude subscription" }))
      .toBeVisible();
    expect(screen.getByRole("button", { name: "Sign out" }).query()).toBeNull();
    expect(screen.getByRole("button", { name: "Manage account" }).query()).toBeNull();
  });

  it("keeps switch account and sign out for a subscription login", async () => {
    await using screen = await render(section(subscription));
    await expect
      .element(screen.getByText("Signed in with your Claude subscription (Max)."))
      .toBeVisible();
    await screen.getByRole("button", { name: "Manage account" }).click();
    await expect.element(page.getByRole("menuitem", { name: "Switch account" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  });

  it("says when the sign-in removed the saved token", async () => {
    using _start = watchSignIn();
    const removed = "Removed the saved token (CLAUDE_CODE_OAUTH_TOKEN) from this provider.";
    await using screen = await render(section(token, true));
    await screen.getByRole("button", { name: "Sign in with Claude subscription" }).click();
    expect(screen.getByText(removed).query()).toBeNull();
    await screen.rerender(section(subscription, false));
    await expect.element(screen.getByText(removed)).toBeVisible();
  });
});

describe("Claude sign-in terminal", () => {
  /** The terminal, and the bytes it sent without resize-only messages. */
  async function renderTerminal() {
    const onResponse = vi.fn<ComponentProps<typeof ProviderAuthTerminal>["onResponse"]>();
    const screen = await render(
      <ProviderAuthTerminal
        output={terminalOutput}
        outputOffset={terminalOutput.length}
        onResponse={onResponse}
      />,
    );
    const sent = () =>
      onResponse.mock.calls.map(([response]) => response.data).filter((data) => data.length > 0);
    return Object.assign(screen, { sent });
  }

  it("opens and copies the sign-in link from the action row", async () => {
    const tab = document.implementation.createHTMLDocument();
    tab.addEventListener("click", (event) => event.preventDefault());
    using _open = vi
      .spyOn(window, "open")
      .mockReturnValue({ opener: null, document: tab } as unknown as Window);
    using copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await using screen = await renderTerminal();
    await screen.getByRole("button", { name: "Open link" }).click();
    await vi.waitFor(() => expect(tab.querySelector("a")?.href).toBe(signInUrl));
    await screen.getByRole("button", { name: "Copy link" }).click();
    await vi.waitFor(() => expect(copy).toHaveBeenCalledWith(signInUrl));
  });

  it("pastes the clipboard into the terminal", async () => {
    using _read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("pasted-code#state");
    await using screen = await renderTerminal();
    await screen.getByRole("button", { name: "Paste" }).click();
    await vi.waitFor(() => expect(screen.sent().join("")).toContain("pasted-code#state"));
  });

  it("sends a typed code, then Enter", async () => {
    await using screen = await renderTerminal();
    const field = screen.getByRole("textbox", { name: "Sign-in code" });
    await expect.element(field).toHaveAttribute("placeholder", "Paste the code here");
    await field.fill("  code-123#state-456  ");
    await screen.getByRole("button", { name: "Send" }).click();
    await vi.waitFor(() => expect(screen.sent().at(-1)).toBe("\r"));
    expect(screen.sent().slice(0, -1).join("")).toContain("code-123#state-456");
    expect(screen.sent().join("")).not.toContain("  code");
    await expect.element(field).toHaveValue("");
  });
});
