// Fork: the model picker's slider. The thumb follows the pointer between stops and snaps to the
// nearest one on release; its colour belongs to the level it stands on.
import type { LucideIcon } from "lucide-react";
import { type CSSProperties, memo, useRef, useState } from "react";
import { cn } from "~/lib/utils";

interface SliderStop {
  id: string;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
}

/** Oklch hues, rising from blue through red to orange so a drag never passes through green. */
const LEVEL_HUES: Readonly<Record<string, number>> = {
  auto: 240,
  default: 240,
  none: 240,
  minimal: 240,
  low: 250,
  medium: 262,
  high: 280,
  xhigh: 305,
  max: 375,
  ultra: 415,
  ultrathink: 415,
  persistent: 415,
};

export const RUNTIME_MODE_HUES: Readonly<Record<string, number>> = {
  "approval-required": 155,
  "auto-accept-edits": 250,
  auto: 290,
  "full-access": 415,
};

function stopHue(stop: SliderStop, index: number, count: number) {
  return (
    LEVEL_HUES[stop.id.toLowerCase()] ??
    RUNTIME_MODE_HUES[stop.id] ??
    250 + (count > 1 ? index / (count - 1) : 0) * 165
  );
}

function hueAt(stops: ReadonlyArray<SliderStop>, position: number) {
  const from = Math.floor(position);
  const to = Math.min(stops.length - 1, from + 1);
  const hues = [from, to].map((index) => stopHue(stops[index]!, index, stops.length));
  return hues[0]! + (hues[1]! - hues[0]!) * (position - from);
}

// More names than this run into each other at the panel's width.
const MAX_STOP_LABELS = 6;
/** Pointer travel that turns a press into a drag. */
const DRAG_THRESHOLD_PX = 3;

/** With many stops, names the current one, and each end unless the current name would touch it. */
function showsStopLabel(stopIndex: number, index: number, count: number) {
  if (count <= MAX_STOP_LABELS || stopIndex === index) return true;
  // One too many: the long last name ("Persistent") and its neighbour take turns.
  if (count === MAX_STOP_LABELS + 1) {
    return stopIndex < count - 2 || (stopIndex === count - 1 && index !== count - 2);
  }
  if (stopIndex === 0) return index < 0 || index > 1;
  return stopIndex === count - 1 && index < count - 2;
}

export const StepSlider = memo(function StepSlider(props: {
  label: string;
  stops: ReadonlyArray<SliderStop>;
  value: string | null;
  disabled?: boolean;
  showLabels?: boolean;
  /** The stop a drag is over, before release picks it; null once the drag ends. */
  onPreview?: (id: string | null) => void;
  onChange: (id: string) => void;
}) {
  const { stops } = props;
  const pressX = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const count = stops.length;
  const index = stops.findIndex((stop) => stop.id === props.value);

  const nearestEnabled = (position: number) => {
    let nearest = -1;
    for (const [candidate, stop] of stops.entries()) {
      if (stop.disabled) continue;
      if (nearest < 0 || Math.abs(candidate - position) < Math.abs(nearest - position)) {
        nearest = candidate;
      }
    }
    return nearest;
  };
  const pick = (next: number) => {
    const stop = stops[next];
    if (!stop || stop.disabled || props.disabled || next === index) return;
    props.onChange(stop.id);
  };
  const positionAt = (track: HTMLElement, clientX: number) => {
    const rect = track.getBoundingClientRect();
    // The end stops sit half the track's height in, so the thumb nests in its rounded ends.
    const inset = rect.height / 2;
    const usable = rect.width - inset * 2;
    const ratio = usable > 0 ? (clientX - rect.left - inset) / usable : 0;
    return Math.min(1, Math.max(0, ratio)) * Math.max(0, count - 1);
  };
  const step = (direction: 1 | -1) => {
    for (let next = index + direction; next >= 0 && next < count; next += direction) {
      if (!stops[next]?.disabled) return pick(next);
    }
  };
  const endDrag = () => {
    pressX.current = null;
    if (drag === null) return;
    setDrag(null);
    props.onPreview?.(null);
  };

  const position = drag ?? index;
  const active = drag === null ? index : nearestEnabled(drag);
  const ActiveIcon = stops[active]?.icon;
  const style =
    position >= 0
      ? ({
          "--step-slider-ratio": count > 1 ? position / (count - 1) : 0,
          "--step-slider-hue": hueAt(stops, position),
        } as CSSProperties)
      : undefined;

  return (
    <div
      className={cn("step-slider select-none", props.disabled && "opacity-60")}
      data-dragging={drag !== null || undefined}
      style={style}
    >
      <div
        role="slider"
        tabIndex={props.disabled ? -1 : 0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, count - 1)}
        aria-valuenow={Math.max(0, active)}
        aria-valuetext={stops[active]?.label}
        aria-disabled={props.disabled || undefined}
        data-model-picker-slider="true"
        className={cn(
          "step-slider-track relative h-6 touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
        onPointerDown={(event) => {
          if (props.disabled || event.button !== 0 || count === 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pressX.current = event.clientX;
        }}
        onPointerMove={(event) => {
          if (pressX.current === null) return;
          if (drag === null && Math.abs(event.clientX - pressX.current) < DRAG_THRESHOLD_PX) return;
          const next = positionAt(event.currentTarget, event.clientX);
          setDrag(next);
          props.onPreview?.(stops[nearestEnabled(next)]?.id ?? null);
        }}
        onPointerUp={(event) => {
          if (pressX.current === null) return;
          const next = nearestEnabled(positionAt(event.currentTarget, event.clientX));
          endDrag();
          pick(next);
        }}
        onPointerCancel={endDrag}
        onKeyDown={(event) => {
          const direction =
            event.key === "ArrowRight" || event.key === "ArrowUp"
              ? 1
              : event.key === "ArrowLeft" || event.key === "ArrowDown"
                ? -1
                : null;
          if (direction !== null) step(direction);
          else if (event.key === "Home") pick(stops.findIndex((stop) => !stop.disabled));
          else if (event.key === "End") pick(stops.findLastIndex((stop) => !stop.disabled));
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {position >= 0 ? (
          <div
            aria-hidden="true"
            data-step-slider-fill="true"
            className="step-slider-fill absolute inset-y-0 left-0 rounded-full"
          />
        ) : null}
        {stops.map((stop, stopIndex) => {
          const Icon = stop.icon;
          return (
            <span
              key={stop.id}
              aria-hidden="true"
              className={cn(
                "step-slider-stop pointer-events-none absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 text-muted-foreground",
                stop.disabled && "opacity-35",
              )}
              style={
                {
                  "--step-slider-stop": count > 1 ? stopIndex / (count - 1) : 0,
                } as CSSProperties
              }
            >
              {Icon ? (
                <Icon className="size-3.5" />
              ) : (
                <span className="size-1 rounded-full bg-current opacity-60" />
              )}
            </span>
          );
        })}
        {position >= 0 ? (
          <span
            aria-hidden="true"
            data-step-slider-thumb="true"
            className="step-slider-thumb pointer-events-none absolute top-1/2 flex size-4.75 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
          >
            {ActiveIcon ? <ActiveIcon className="size-3" /> : null}
          </span>
        ) : null}
      </div>
      {props.showLabels ? (
        <div className="relative mt-1.5 h-4" aria-hidden="true">
          {stops.map((stop, stopIndex) => {
            if (!showsStopLabel(stopIndex, active, count)) return null;
            // A long end name, such as "Persistent", grows inward instead of past the panel.
            const atStart = stopIndex === 0;
            const atEnd = stopIndex === count - 1;
            return (
              <button
                key={stop.id}
                type="button"
                tabIndex={-1}
                disabled={props.disabled || stop.disabled}
                className={cn(
                  "absolute top-0 cursor-pointer whitespace-nowrap text-2xs leading-4 transition-colors disabled:cursor-not-allowed",
                  atStart ? "left-1" : atEnd ? "right-1" : "step-slider-stop -translate-x-1/2",
                  stopIndex === active
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                style={
                  atStart || atEnd
                    ? undefined
                    : ({ "--step-slider-stop": stopIndex / (count - 1) } as CSSProperties)
                }
                onClick={() => pick(stopIndex)}
              >
                {stop.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
});
