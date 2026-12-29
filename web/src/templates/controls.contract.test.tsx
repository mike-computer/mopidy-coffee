/** What every look's player controls do; their behaviour is tested in `shared`. */
import { act, fireEvent, screen } from "@testing-library/react";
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
import { dropPosition, dropVolume } from "../core/player";
import { applyMessage } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** Requests wait until the test answers them. */
let requests: {
  path: string;
  body: unknown;
  answer: (status: number) => void;
}[];

// One clock for all tests: a wish remembers when it last sent.
beforeAll(() => {
  vi.useFakeTimers();
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  await vi.advanceTimersByTimeAsync(1_000);
  requests = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    return new Promise<Response>((resolve) => {
      requests.push({
        path: url.pathname.replace("/api/", ""),
        body: JSON.parse(init.body as string),
        answer: (status) => {
          resolve(new Response(null, { status }));
        },
      });
    });
  });
});

afterEach(async () => {
  await act(async () => {
    dropVolume();
    dropPosition();
    for (const request of requests) request.answer(204);
    await vi.runOnlyPendingTimersAsync();
  });
  vi.unstubAllGlobals();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function answer(status = 204) {
  await act(async () => {
    requests.at(-1)?.answer(status);
    await vi.advanceTimersByTimeAsync(0);
  });
}

const sent = () => requests.map(({ path, body }) => [path, body]);

function receive(
  playback: Partial<State["playback"]> = {},
  values: Partial<State> = {},
) {
  const current = entry(7, { lengthMs: 228_000 });
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          mixer: { volume: 40, mute: false },
          playback: {
            state: "paused",
            current,
            positionMs: 20_000,
            streamTitle: null,
            ...playback,
          },
          queue: [current, entry(8)],
          ...values,
        }),
      }),
    );
  });
}

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => {
  fireEvent.click(button(name));
};
const slider = (name: string) =>
  screen.getByRole<HTMLInputElement>("slider", { name });
const volume = () => slider("Volume");
const position = () => slider("Song position");
const slot = (container: Element, name: string) =>
  container.querySelector(`[data-slot="${name}"]`)?.textContent ?? "";

const input = (element: HTMLElement, value: number) => {
  fireEvent.input(element, { target: { value: String(value) } });
};
const drag = (element: HTMLElement, ...values: number[]) => {
  fireEvent.pointerDown(element);
  for (const value of values) input(element, value);
};
const letGo = (element: HTMLElement) => {
  fireEvent.pointerUp(element);
  fireEvent.change(element);
};

describeTemplates("every template has the playback buttons", (show) => {
  test.each([
    ["stopped", "Play", "playback/play"],
    ["playing", "Pause", "playback/pause"],
    ["paused", "Play", "playback/play"],
  ] as const)(
    "The play button follows the player (%s)",
    async (player, name, path) => {
      await show();
      receive({ state: player });

      click(name);

      expect(sent()).toEqual([[path, {}]]);
    },
  );

  test("Next and previous name the current song", async () => {
    await show();
    receive();

    click("Next song");
    click("Previous song");

    expect(sent()).toEqual([
      ["playback/next", { tlid: 7 }],
      ["playback/previous", { tlid: 7 }],
    ]);
  });

  test("Impatient presses send one command", async () => {
    await show();
    receive();

    for (let i = 0; i < 5; i++) click("Next song");

    expect(requests).toHaveLength(1);
    expect(button("Next song").getAttribute("aria-busy")).toBe("true");
    await answer();
    expect(button("Next song").getAttribute("aria-busy")).toBeNull();
    click("Next song");
    expect(requests).toHaveLength(2);
    for (let i = 0; i < 5; i++) click("Play");
    expect(requests).toHaveLength(3);
  });

  test("A button that can do nothing is disabled", async () => {
    await show();
    receive({ state: "stopped", current: null }, { queue: [] });

    for (const name of ["Previous song", "Play", "Next song"]) {
      click(name);
      const found = button(name);
      expect(found.getAttribute("aria-disabled")).toBe("true");
      found.focus();
      expect(document.activeElement).toBe(found);
    }
    expect(requests).toEqual([]);
  });

  test("A failed press is explained", async () => {
    await show();
    receive();

    click("Next song");
    await answer(502);

    expect(screen.getByRole("status").textContent).toBe(
      "That did not work. Try again.",
    );
    click("Next song");
    expect(requests).toHaveLength(2);
    for (let i = 0; i < 5; i++) click("Play");
    expect(requests).toHaveLength(3);
  });
});

describeTemplates(
  "every template has a volume slider and a mute button",
  (show) => {
    test("Muted differs from silent", async () => {
      const { container } = await show();
      receive({}, { mixer: { volume: 40, mute: true } });
      expect(slot(container, "volume")).toBe("Off");
      expect(button("Mute").getAttribute("aria-pressed")).toBe("true");
      expect(volume().value).toBe("40");

      receive({}, { mixer: { volume: 0, mute: false } });

      expect(slot(container, "volume")).toBe("0");
      expect(button("Mute").getAttribute("aria-pressed")).toBe("false");
    });

    test("The mute button toggles", async () => {
      await show();
      receive();

      click("Mute");

      expect(sent()).toEqual([["mixer/mute", { mute: true }]]);
    });

    test("Without a mixer the volume is not available", async () => {
      const { container } = await show();
      receive({}, { mixer: { volume: null, mute: null } });

      expect(volume().disabled).toBe(true);
      expect(volume().getAttribute("aria-valuetext")).toBe("Not available");
      expect(button("Mute").getAttribute("aria-disabled")).toBe("true");
      expect(slot(container, "volume")).toBe("–");
    });

    test("Another person's change does not pull the slider away", async () => {
      await show();
      receive();

      drag(volume(), 60, 70);
      receive({}, { mixer: { volume: 11, mute: false } });
      expect(volume().value).toBe("70");

      letGo(volume());
      await pass(100);
      await answer();
      await pass(100);
      await answer();
      await pass(1_000);
      expect(volume().value).toBe("11");
    });

    test("A failed volume change shows the real volume", async () => {
      await show();
      receive();

      drag(volume(), 70);
      letGo(volume());
      await answer(502);

      expect(volume().value).toBe("40");
      expect(screen.getByRole("status").textContent).toBe(
        "That did not work. Try again.",
      );
    });
  },
);

describeTemplates(
  "every template shows the progress and lets the user seek",
  (show) => {
    test("A drag seeks once", async () => {
      const { container } = await show();
      receive();

      drag(position(), 30, 50, 70);
      expect(slot(container, "progress")).toBe("1:103:48");
      expect(requests).toEqual([]);
      letGo(position());
      await pass(500);

      expect(sent()).toEqual([["playback/seek", { positionMs: 70_000 }]]);
    });

    test("The progress does not jump back after a seek", async () => {
      await show();
      receive();
      drag(position(), 70);
      letGo(position());

      receive({ positionMs: 20_000 });
      expect(position().value).toBe("70");

      await answer();
      await pass(10);
      receive({ positionMs: 70_000 });
      expect(position().value).toBe("70");
      receive({ positionMs: 30_000 });
      expect(position().value).toBe("30");

      drag(position(), 80);
      letGo(position());
      await pass(100);
      await answer(502);
      expect(position().value).toBe("30");
    });

    test("A stream without a length cannot be sought", async () => {
      const { container } = await show();
      receive({
        state: "playing",
        current: entry(7, { lengthMs: null }),
        positionMs: 9_000,
      });

      expect(slot(container, "progress")).toBe("0:09");
      expect(position().disabled).toBe(true);
      expect(button("Next song").getAttribute("aria-disabled")).toBeNull();
    });
  },
);

describeTemplates("the controls are accessible", (show) => {
  test.each([
    ["playing", { state: "playing" }, {}],
    ["without a mixer", {}, { mixer: { volume: null, mute: null } }],
  ] as const)("%s", async (_, playback, values) => {
    const { container } = await show();
    receive(playback, values);

    vi.useRealTimers();
    expect(await findAxeViolations(container)).toEqual([]);
    vi.useFakeTimers();
  });

  test("pending", async () => {
    const { container } = await show();
    receive();
    click("Next song");

    vi.useRealTimers();
    expect(await findAxeViolations(container)).toEqual([]);
    vi.useFakeTimers();
  });
});
