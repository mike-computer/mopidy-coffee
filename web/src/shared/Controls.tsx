/**
 * The controls of the player: behaviour and names. All looks are in the
 * templates, which give a class.
 */
import {
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";

import {
  type ButtonState,
  dropPosition,
  dropVolume,
  setPosition,
  setVolume,
  useProgress,
  useVolume,
} from "../core/player";
import { spokenTime } from "../core/position";
import { useTooltip } from "../core/shortcuts";

export function ControlButton({
  label,
  pending,
  disabled,
  pressed,
  onPress,
  className,
  children,
  ...rest
}: Omit<ButtonState, "onPress"> &
  Pick<ComponentProps<"button">, "title" | "onPointerDown"> & {
    onPress: (event: MouseEvent) => void;
    className?: string;
    children: ReactNode;
  }) {
  return (
    <button
      // `title`, `onPointerDown` and data attributes.
      {...rest}
      type="button"
      className={className}
      aria-label={label}
      aria-busy={pending || undefined}
      aria-pressed={pressed}
      // Not `disabled`: the focus would be lost when the last song ends.
      aria-disabled={disabled || undefined}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

type SliderProps = Omit<ComponentProps<"input">, "onInput" | "value"> & {
  value: number;
  max: number;
  /** The value while it moves; `send` is false for the first under a finger. */
  onInput: (value: number, send: boolean) => void;
  /** The end of a drag, and every key step. */
  onRelease: (value: number) => void;
  onDrop: () => void;
};

/** A native range input, which brings touch, mouse, keyboard and its role. */
function Slider({
  value,
  max,
  onInput,
  onRelease,
  onDrop,
  ...rest
}: SliderProps) {
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef({
    pointer: false,
    moved: false,
    /** The last value of an interaction that has not ended. */
    last: null as number | null,
    scrolled: false,
  });

  useEffect(() => {
    const slider = input.current!;
    let timer: number | undefined;
    function release() {
      const { last } = drag.current;
      if (last === null) return;
      drag.current.last = null;
      onRelease(last);
    }
    // A drag that ends where it began brings no `change`, so wait a moment.
    function handlePointerUp() {
      if (!drag.current.pointer) return;
      drag.current.pointer = false;
      timer = window.setTimeout(release);
    }
    // React has no event of its own for the end of a drag or a key step.
    slider.addEventListener("change", release);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.clearTimeout(timer);
      slider.removeEventListener("change", release);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [onRelease]);

  useEffect(() => onDrop, [onDrop]);

  const style: CSSProperties & Record<"--f", number> = {
    "--f": max ? value / max : 0,
  };
  return (
    <input
      {...rest}
      ref={input}
      type="range"
      min={0}
      max={max}
      step={1}
      value={value}
      style={style}
      onChange={(event) => {
        const state = drag.current;
        if (state.scrolled) return;
        state.last = Number(event.target.value);
        // A finger that goes down to scroll also brings a first value.
        const send = !state.pointer || state.moved;
        state.moved = true;
        onInput(state.last, send);
      }}
      onPointerDown={() => {
        drag.current = {
          pointer: true,
          moved: false,
          last: null,
          scrolled: false,
        };
      }}
      onKeyDown={() => {
        drag.current.pointer = false;
        drag.current.scrolled = false;
      }}
      onPointerCancel={() => {
        // The page scrolls. The browser still reports a `change` after this.
        drag.current = {
          pointer: false,
          moved: false,
          last: null,
          scrolled: true,
        };
        onDrop();
      }}
    />
  );
}

const showPosition = (seconds: number) => {
  setPosition(seconds * 1000, { held: true, send: false });
};
const seek = (seconds: number) => {
  setPosition(seconds * 1000, { held: false, send: true });
};

/** The position in whole seconds. */
export function SeekSlider({ className }: { className?: string }) {
  const { position, lengthMs, canSeek } = useProgress();
  const max = Math.floor((lengthMs ?? 0) / 1000);
  const tooltip = useTooltip();
  const value = Math.min(Math.floor((position ?? 0) / 1000), max);
  return (
    <Slider
      className={className}
      aria-label="Song position"
      title={tooltip("seek", "Song position")}
      aria-valuetext={
        lengthMs === null
          ? "No length"
          : `${spokenTime(value)} of ${spokenTime(max)}`
      }
      disabled={!canSeek}
      value={value}
      max={max}
      onInput={showPosition}
      onRelease={seek}
      onDrop={dropPosition}
    />
  );
}

const moveVolume = (value: number, send: boolean) => {
  setVolume(value, { held: true, send });
};
const releaseVolume = (value: number) => {
  setVolume(value, { held: false, send: true });
};

export function VolumeSlider({ className }: { className?: string }) {
  const { volume, muted } = useVolume();
  const tooltip = useTooltip();
  let text = "Not available";
  if (volume !== null)
    text = muted ? `${String(volume)}, muted` : String(volume);
  return (
    <Slider
      className={className}
      aria-label="Volume"
      title={tooltip("volume", "Volume")}
      aria-valuetext={text}
      data-muted={muted || undefined}
      disabled={volume === null}
      value={volume ?? 0}
      max={100}
      onInput={moveVolume}
      onRelease={releaseVolume}
      onDrop={dropVolume}
    />
  );
}
