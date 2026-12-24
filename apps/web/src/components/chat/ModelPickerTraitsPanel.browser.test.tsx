import "~/index.css";

import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { render } from "../../../test/render";
import { Combobox, ComboboxList } from "../ui/combobox";
import { ComposerFooterModeControls } from "./ComposerFooterControls";
import { ModelListRow } from "./ModelListRow";
import { ComposerEffortSliderPicker, ComposerFastToggle } from "./ModelPickerTraitsPanel";
import { resolveRuntimeModeOption } from "./runtimeModeConfig";
import { StepSlider } from "./StepSlider";
import { ScrollToEndButton } from "./TimelineOverlays";

const stops = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High", disabled: true },
  { id: "max", label: "Max" },
];

const codexModel: ServerProviderModel = {
  slug: "gpt-5.4",
  name: "GPT-5.4",
  isCustom: false,
  capabilities: {
    optionDescriptors: [
      {
        id: "reasoningEffort",
        label: "Reasoning",
        type: "select",
        options: [
          { id: "low", label: "Low" },
          { id: "medium", label: "Medium", isDefault: true },
          { id: "high", label: "High" },
        ],
      },
      {
        id: "serviceTier",
        label: "Speed",
        type: "select",
        options: [
          { id: "default", label: "Standard", isDefault: true },
          { id: "fast", label: "Fast" },
        ],
      },
      {
        id: "cyberAccessProgram",
        label: "Cyber Access",
        type: "select",
        options: [
          { id: "standard", label: "Standard", isDefault: true },
          { id: "verified", label: "Verified" },
        ],
      },
    ],
  },
};

it.each([
  { value: "low", extra: [], shown: ["Low", "Medium", "High", "xHigh", "Max", "Persistent"] },
  { value: "ultra", extra: [], shown: ["Low", "Medium", "High", "xHigh", "Max", "Ultra"] },
  { value: "low", extra: ["Minimal"], shown: ["Low", "Persistent"] },
  { value: "high", extra: ["Minimal"], shown: ["Minimal", "High", "Persistent"] },
])("names only levels that fit when there are many, at $value", async ({ value, extra, shown }) => {
  const many = [...extra, "Low", "Medium", "High", "xHigh", "Max", "Ultra", "Persistent"].map(
    (label) => ({ id: label.toLowerCase(), label }),
  );
  await using screen = await render(
    <div style={{ width: 300 }}>
      <StepSlider label="Effort" stops={many} value={value} showLabels onChange={() => {}} />
    </div>,
  );

  const track = screen.container.querySelector('[role="slider"]')!.getBoundingClientRect();
  const labels = [...screen.container.querySelectorAll("button")];
  expect(labels.map((label) => label.textContent)).toEqual(shown);
  const boxes = labels.map((label) => label.getBoundingClientRect());
  expect(boxes.every((box) => box.left >= track.left && box.right <= track.right)).toBe(true);
  expect(boxes.every((box, i) => i === 0 || box.left > boxes[i - 1]!.right)).toBe(true);
});

it("picks a level by its label, and the arrow keys skip levels that are unavailable", async () => {
  const onChange = vi.fn();
  await using _screen = await render(
    <StepSlider label="Effort" stops={stops} value="medium" showLabels onChange={onChange} />,
    { router: false },
  );
  const slider = page.getByRole("slider", { name: "Effort" });
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");

  await page.getByText("Low", { exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith("low");

  (slider.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(onChange).toHaveBeenLastCalledWith("max");
  await userEvent.keyboard("{Home}");
  expect(onChange).toHaveBeenLastCalledWith("low");
  expect(onChange).toHaveBeenCalledTimes(3);
});

it("follows the pointer between levels and picks only on release", async () => {
  const onChange = vi.fn();
  const onPreview = vi.fn();
  await using _screen = await render(
    <div style={{ width: 300 }}>
      <StepSlider
        label="Effort"
        stops={stops}
        value="low"
        showLabels
        onPreview={onPreview}
        onChange={onChange}
      />
    </div>,
    { router: false },
  );
  const slider = page.getByRole("slider", { name: "Effort" });
  const track = slider.element() as HTMLElement;
  const thumb = track.querySelector<HTMLElement>('[data-step-slider-thumb="true"]')!;
  const fill = track.querySelector<HTMLElement>('[data-step-slider-fill="true"]')!;
  const box = track.getBoundingClientRect();
  const drag = (type: string, x: number) =>
    track.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 1,
        button: 0,
        clientX: box.left + x,
        clientY: box.top + 12,
      }),
    );
  // A synthetic pointer cannot be captured.
  track.setPointerCapture = () => {};
  drag("pointerdown", 12);
  drag("pointermove", 80);
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
  const thumbBox = thumb.getBoundingClientRect();
  expect(thumbBox.left + thumbBox.width / 2 - box.left).toBeCloseTo(80, 0);
  // The fill wraps the thumb with the gap the track leaves above and below it.
  const gap = (box.height - thumbBox.height) / 2;
  expect(fill.getBoundingClientRect().right - thumbBox.right).toBeCloseTo(gap, 0);
  expect(onPreview).toHaveBeenLastCalledWith("medium");
  expect(onChange).not.toHaveBeenCalled();

  // "high" is disabled, so letting go near it lands on the closest level that is not.
  drag("pointermove", 215);
  drag("pointerup", 215);
  expect(onChange.mock.calls).toEqual([["max"]]);
  expect(onPreview).toHaveBeenLastCalledWith(null);
});

it("ignores input while disabled", async () => {
  const onChange = vi.fn();
  await using _screen = await render(
    <StepSlider label="Effort" stops={stops} value="low" disabled showLabels onChange={onChange} />,
    { router: false },
  );
  (page.getByRole("slider", { name: "Effort" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(onChange).not.toHaveBeenCalled();
});

it("toggles Fast from the standalone lightning button and keeps Fast out of the effort slider", async () => {
  const onModelOptionsChange = vi.fn();
  const provider = ProviderDriverKind.make("codex");
  const instanceId = ProviderInstanceId.make("codex");
  await using _screen = await render(
    <div className="flex items-center gap-1">
      <ComposerFastToggle
        provider={provider}
        instanceId={instanceId}
        models={[codexModel]}
        model="gpt-5.4"
        modelOptions={[{ id: "reasoningEffort", value: "medium" }]}
        onModelOptionsChange={onModelOptionsChange}
      />
      <ComposerEffortSliderPicker
        provider={provider}
        instanceId={instanceId}
        models={[codexModel]}
        model="gpt-5.4"
        modelOptions={[{ id: "reasoningEffort", value: "medium" }]}
        isComposerOwned
        onModelOptionsChange={onModelOptionsChange}
      />
    </div>,
    { router: false },
  );

  const fastButton = page.getByRole("button", { name: "Fast mode: Off" });
  await expect.element(fastButton).toHaveAttribute("aria-pressed", "false");
  await fastButton.click();
  expect(onModelOptionsChange).toHaveBeenLastCalledWith(
    expect.arrayContaining([{ id: "serviceTier", value: "fast" }]),
  );

  const effortButton = page.getByRole("button", { name: /Medium/ });
  await expect.element(effortButton).not.toHaveTextContent("Fast");
  await effortButton.click();

  await expect.element(page.getByRole("slider", { name: "Reasoning" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Cyber Access/ })).toBeVisible();
  await page.getByText("High", { exact: true }).click();
  expect(onModelOptionsChange).toHaveBeenLastCalledWith(
    expect.arrayContaining([{ id: "reasoningEffort", value: "high" }]),
  );
});

it.each([
  { cyber: "standard", label: "Medium" },
  { cyber: "verified", label: "Medium · Verified" },
])(
  "the effort control's label leaves out Fast and choices at their default ($cyber)",
  async ({ cyber, label }) => {
    await using screen = await render(
      <ComposerEffortSliderPicker
        provider={ProviderDriverKind.make("codex")}
        instanceId={ProviderInstanceId.make("codex")}
        models={[codexModel]}
        model="gpt-5.4"
        modelOptions={[
          { id: "reasoningEffort", value: "medium" },
          { id: "serviceTier", value: "fast" },
          { id: "cyberAccessProgram", value: cyber },
        ]}
        onModelOptionsChange={() => {}}
      />,
      { router: false },
    );
    const effort = screen.getByRole("button", { name: /^Medium/ });
    await expect.element(effort).toBeVisible();
    expect(effort.element().textContent).toBe(label);
  },
);

it.each([
  { current: "medium", stops: ["Low", "Medium"] },
  // The level in use stays, so the slider always shows where it stands.
  { current: "high", stops: ["Low", "Medium", "High"] },
])("leaves hidden levels off the slider while $current is in use", async ({ current, stops }) => {
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, hiddenEffortLevels: ["high"] });
  try {
    await using _screen = await render(
      <ComposerEffortSliderPicker
        provider={ProviderDriverKind.make("codex")}
        instanceId={ProviderInstanceId.make("codex")}
        models={[codexModel]}
        model="gpt-5.4"
        modelOptions={[{ id: "reasoningEffort", value: current }]}
        isComposerOwned
        onModelOptionsChange={() => {}}
      />,
      { router: false },
    );
    await page.getByRole("button").click();
    const slider = page.getByRole("slider", { name: "Reasoning" });
    await expect.element(slider).toHaveAttribute("aria-valuemax", String(stops.length - 1));
    const labels = [...slider.element().parentElement!.querySelectorAll("button")];
    expect(labels.map((label) => label.textContent)).toEqual(stops);

    await slider.click({ button: "right" });
    await expect.element(page.getByText("Show in effort slider")).toBeVisible();
  } finally {
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});

it("opens only the permissions slider from the composer mode button", async () => {
  const onRuntimeModeChange = vi.fn();
  const options = [
    resolveRuntimeModeOption("approval-required"),
    resolveRuntimeModeOption("auto-accept-edits"),
    resolveRuntimeModeOption("full-access"),
  ];
  await using _screen = await render(
    <ComposerFooterModeControls
      runtimeMode="full-access"
      runtimeModeOptions={options}
      onRuntimeModeChange={onRuntimeModeChange}
    />,
    { router: false },
  );

  const modeTrigger = page.getByRole("button", { name: "Runtime mode" });
  await modeTrigger.click();
  const slider = page.getByRole("slider", { name: "Runtime mode" });
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Full access");
  (slider.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(onRuntimeModeChange).toHaveBeenCalledWith("auto-accept-edits");
});

it("renders Scroll to end as an icon-only round button without visible text", async () => {
  const onScrollToEnd = vi.fn();
  await using _screen = await render(
    <div className="relative h-32 w-64">
      <ScrollToEndButton bottom={8} summary="1 queued" onScrollToEnd={onScrollToEnd} />
    </div>,
    { router: false },
  );
  const button = page.getByRole("button", { name: "Scroll to end" });
  await expect.element(button).toBeVisible();
  expect((button.element() as HTMLElement).textContent?.trim()).toBe("");
  await button.click();
  expect(onScrollToEnd).toHaveBeenCalledTimes(1);
});

it("mounts model row signal effort bars only while hovered, without visible level text", async () => {
  const onPickEffort = vi.fn();
  const instanceId = ProviderInstanceId.make("codex");
  const driverKind = ProviderDriverKind.make("codex");
  await using screen = await render(
    <Combobox open onOpenChange={() => {}}>
      <ComboboxList>
        <ModelListRow
          index={0}
          slug="gpt-5.4"
          name="GPT-5.4"
          instanceId={instanceId}
          driverKind={driverKind}
          providerDisplayName="Codex"
          isFavorite={false}
          isSelected={false}
          showProvider={false}
          onToggleFavorite={() => {}}
          effortChoices={[
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ]}
          onPickEffort={onPickEffort}
        />
      </ComboboxList>
    </Combobox>,
    { router: false },
  );

  expect(screen.container.querySelector("[data-model-effort-bars]")).toBeNull();
  const option = page.getByRole("option", { name: /GPT-5\.4/ });
  await option.hover();
  const bars = screen.container.querySelector<HTMLElement>("[data-model-effort-bars]");
  expect(bars).not.toBeNull();
  expect(bars?.textContent?.trim()).toBe("");
  await page.getByRole("button", { name: "Use with High effort" }).click();
  expect(onPickEffort).toHaveBeenCalledWith(instanceId, "gpt-5.4", "high");
});
