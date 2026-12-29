/** jsdom has no dragging, so each test fires the events that a browser would. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";

import type { State } from "../api/messages";
import { dropPosition, dropVolume, useTransport } from "../core/player";
import { applyMessage, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { entry, snapshot, state } from "../test/messages";
import { ControlButton, SeekSlider, VolumeSlider } from "./Controls";

/** How long the server takes to answer: longer than between two requests. */
const ANSWER = 150;

let sent: { path: string; body: unknown }[];
let underWay: number;
let mostAtOnce: number;

// One clock for all tests: a wish remembers when it last sent.
beforeAll(() => {
  vi.useFakeTimers();
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  await vi.advanceTimersByTimeAsync(1_000);
  store.setState(store.getInitialState(), true);
  sent = [];
  underWay = 0;
  mostAtOnce = 0;
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    sent.push({
      path: url.pathname.replace("/api/", ""),
      body: JSON.parse(init.body as string),
    });
    mostAtOnce = Math.max(mostAtOnce, ++underWay);
    return new Promise<Response>((resolve) => {
      window.setTimeout(() => {
        underWay -= 1;
        resolve(new Response(null, { status: 204 }));
      }, ANSWER);
    });
  });
});

afterEach(async () => {
  await act(async () => {
    dropVolume();
    dropPosition();
    await vi.runAllTimersAsync();
  });
  vi.unstubAllGlobals();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function receive(
  playback: Partial<State["playback"]> = {},
  volume: number | null = 40,
  mute: boolean | null = volume === null ? null : false,
) {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          mixer: { volume, mute },
          playback: {
            state: "paused",
            current: entry(1, { lengthMs: 228_000 }),
            positionMs: 20_000,
            streamTitle: null,
            ...playback,
          },
          queue: [entry(1), entry(2)],
        }),
      }),
    );
  });
}

const volume = () =>
  screen.getByRole<HTMLInputElement>("slider", { name: "Volume" });
const position = () =>
  screen.getByRole<HTMLInputElement>("slider", { name: "Song position" });

const input = (slider: HTMLElement, value: number) => {
  fireEvent.input(slider, { target: { value: String(value) } });
};

/** A finger that goes down and moves over these values. */
function drag(slider: HTMLElement, ...values: number[]) {
  fireEvent.pointerDown(slider);
  for (const value of values) input(slider, value);
}

function letGo(slider: HTMLElement) {
  fireEvent.pointerUp(slider);
  fireEvent.change(slider);
}

function arrow(slider: HTMLElement, value: number) {
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  input(slider, value);
  fireEvent.change(slider);
}

test("A drag sends few commands and the last value", async () => {
  receive();
  render(<VolumeSlider />);

  fireEvent.pointerDown(volume());
  for (let value = 41; value <= 80; value++) {
    input(volume(), value);
    await pass(25);
  }
  letGo(volume());
  await pass(500);

  expect(sent.length).toBeGreaterThan(5);
  expect(sent.length).toBeLessThanOrEqual(11);
  expect(mostAtOnce).toBe(1);
  expect(sent.at(-1)).toEqual({ path: "mixer/volume", body: { volume: 80 } });
});

test("the first value under a finger is shown and not sent", async () => {
  receive();
  render(<VolumeSlider />);

  drag(volume(), 70);
  await pass(500);

  expect(volume().value).toBe("70");
  expect(sent).toEqual([]);
});

test("a press without any movement sends nothing", async () => {
  receive();
  render(<VolumeSlider />);

  fireEvent.pointerDown(volume());
  fireEvent.pointerUp(volume());
  await pass(500);

  expect(sent).toEqual([]);
});

test("A drag that ends where it began", async () => {
  receive();
  render(<VolumeSlider />);

  drag(volume(), 45, 60, 40);
  fireEvent.pointerUp(volume());
  await pass(500);

  expect(sent.at(-1)).toEqual({ path: "mixer/volume", body: { volume: 40 } });
  receive({}, 11);
  expect(volume().value).toBe("11");
});

test("Scrolling the page does not change the volume", async () => {
  receive();
  render(<VolumeSlider />);

  drag(volume(), 70);
  fireEvent.pointerCancel(volume());
  // Whatever the browser still reports of that finger.
  input(volume(), 80);
  fireEvent.change(volume());
  await pass(500);

  expect(volume().value).toBe("40");
  expect(sent).toEqual([]);

  arrow(volume(), 41);
  await pass(500);
  expect(sent.at(-1)).toEqual({ path: "mixer/volume", body: { volume: 41 } });
});

test("A song that ends during a drag is not sought", async () => {
  receive();
  render(<SeekSlider />);

  drag(position(), 60, 70);
  receive({ current: entry(2, { lengthMs: 200_000 }), positionMs: 0 });
  letGo(position());
  await pass(500);

  expect(sent).toEqual([]);
  expect(position().value).toBe("0");
});

test("The arrow keys seek", async () => {
  receive();
  render(<SeekSlider />);

  arrow(position(), 21);
  arrow(position(), 22);
  arrow(position(), 23);

  expect(position().value).toBe("23");
  await pass(500);
  expect(sent.at(-1)).toEqual({
    path: "playback/seek",
    body: { positionMs: 23_000 },
  });
});

test("One arrow key step stays", async () => {
  receive();
  render(<SeekSlider />);

  arrow(position(), 21);
  await pass(ANSWER + 10);
  receive({ positionMs: 21_000 });
  expect(position().value).toBe("21");

  await pass(2_000);
  expect(position().value).toBe("21");
});

test("Screen readers hear the position in words", () => {
  receive({ positionMs: 95_000 });
  render(<SeekSlider />);

  expect(position().getAttribute("aria-valuetext")).toBe(
    "1 minute 35 of 3 minutes 48",
  );
});

test("a song without a length has no position to seek", () => {
  receive({ current: entry(1, { lengthMs: null }) });
  render(<SeekSlider />);

  expect(position().disabled).toBe(true);
  expect(position().getAttribute("aria-valuetext")).toBe("No length");
});

test("the volume says whether it is muted or not available", () => {
  receive({}, 40, true);
  render(<VolumeSlider />);
  expect(volume().getAttribute("aria-valuetext")).toBe("40, muted");

  receive({}, 40);
  expect(volume().getAttribute("aria-valuetext")).toBe("40");

  receive({}, null);
  expect(volume().getAttribute("aria-valuetext")).toBe("Not available");
  expect(volume().disabled).toBe(true);
});

test("a slider that goes away forgets its wish", () => {
  receive();
  const { unmount } = render(<VolumeSlider />);
  drag(volume(), 70);

  unmount();

  expect(store.getState().wishes.volume).toBeNull();
});

function Buttons() {
  const { play, next } = useTransport();
  return (
    <>
      <ControlButton {...play} className="sr-only">
        ▶
      </ControlButton>
      <ControlButton {...next} className="sr-only">
        ▶▶
      </ControlButton>
    </>
  );
}

test("a button that can do nothing stays focusable, and busy ones say so", async () => {
  receive({ state: "stopped", current: null });
  const { container } = render(<Buttons />);
  const next = screen.getByRole<HTMLButtonElement>("button", {
    name: "Next song",
  });
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.disabled).toBe(false);

  const play = screen.getByRole("button", { name: "Play" });
  fireEvent.click(play);
  expect(play.getAttribute("aria-busy")).toBe("true");

  await pass(ANSWER + 10);
  expect(play.getAttribute("aria-busy")).toBeNull();
  vi.useRealTimers();
  expect(await findAxeViolations(container)).toEqual([]);
  vi.useFakeTimers();
});
