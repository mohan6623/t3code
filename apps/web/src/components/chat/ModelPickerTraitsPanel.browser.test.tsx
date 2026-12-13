import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { StepSlider } from "./ModelPickerTraitsPanel";

const stops = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High", disabled: true },
  { id: "max", label: "Max" },
];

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
