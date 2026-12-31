import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { runCommand } from "../core/commands";
import { type AppStatus, store } from "../core/store";
import { runStep } from "../core/undo";
import { findAxeViolations } from "../test/axe";
import { enter } from "../test/enter";
import { Messages } from "./Messages";

beforeEach(() => {
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const said = () => screen.getByRole("status").textContent;

/** Send a command that the server answers like this. */
async function fail(name: string, status: number, body: string | null = null) {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status })));
  await act(() => runCommand(name, name));
}

test.each<[AppStatus, string]>([
  ["connecting", "Connecting…"],
  ["waiting", "Waiting for Mopidy…"],
  ["busy", "Mopidy is busy"],
  ["reconnecting", "Reconnecting…"],
  ["live", ""],
])("each connection problem is said in words (%s)", async (status, words) => {
  const { container } = render(<Messages />);
  const region = screen.getByRole("status");

  act(enter[status]);

  // One region that stays, so that screen readers announce what changes.
  expect(screen.getByRole("status")).toBe(region);
  expect(region.textContent).toBe(words);
  expect(screen.queryByRole("button")).toBeNull();
  expect(await findAxeViolations(container)).toEqual([]);
});

test.each([
  [500, null, "That did not work. Try again."],
  [504, '{"sent": false}', "Mopidy could not do that."],
  [504, '{"sent": true}', "No answer from Mopidy. It may still happen."],
])(
  "a failed command is explained until it is dismissed (%i %s)",
  async (status, body, words) => {
    enter.live();
    const { container } = render(<Messages />);

    await fail("play", status, body);
    expect(said()).toBe(words);
    expect(await findAxeViolations(container)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(said()).toBe("");
    expect(screen.queryByRole("button")).toBeNull();
  },
);

test("the newest failed command is the one explained", async () => {
  enter.live();
  render(<Messages />);
  await fail("play", 500);
  await fail("skip", 504, '{"sent": false}');
  expect(said()).toBe("Mopidy could not do that.");

  await fail("play", 500);
  expect(said()).toBe("That did not work. Try again.");

  // Dismissing does not bring up an older failure.
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(said()).toBe("");
});

test("a connection problem is shown before a failed command", async () => {
  enter.live();
  render(<Messages />);
  await fail("play", 500);

  act(() => {
    store.setState({ connection: "reconnecting" });
  });
  expect(said()).toBe("Reconnecting…");
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();

  act(enter.live);
  expect(said()).toBe("That did not work. Try again.");
});

/** Answers every step with a name of its own, and every undo with 204. */
function answerSteps() {
  let steps = 0;
  const fetchMock = vi.fn<typeof fetch>((url) =>
    Promise.resolve(
      (url as URL).pathname.endsWith("queue/undo")
        ? new Response(null, { status: 204 })
        : Response.json({ undo: `step-${String(++steps)}` }),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const step = (text: string, name = text) =>
  act(() => runStep(name, `queue/${name}`, {}, text));

const offered = () => screen.queryByRole("button", { name: "Undo" });

/** Press "Undo"; the answer comes a moment later. */
const press = () =>
  act(() => {
    offered()!.click();
    return Promise.resolve();
  });

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Render with time that only the test moves. */
function showOffers() {
  vi.useFakeTimers();
  enter.live();
  const fetchMock = answerSteps();
  return { fetchMock, ...render(<Messages />) };
}

test("a step can be undone from the message", async () => {
  enter.live();
  const fetchMock = answerSteps();
  const { container } = render(<Messages />);

  await step("Song removed");

  expect(said()).toBe("Song removed");
  expect(await findAxeViolations(container)).toEqual([]);
  await press();
  expect(fetchMock.mock.lastCall?.[1]?.body).toBe('{"undo":"step-1"}');
  expect(said()).toBe("");
  expect(offered()).toBeNull();
});

test("several steps are undone in turn", async () => {
  const { fetchMock } = showOffers();
  await step("Song removed");
  await step("Queue cleared");
  expect(said()).toBe("Queue cleared");

  await press();

  expect(fetchMock.mock.lastCall?.[1]?.body).toBe('{"undo":"step-2"}');
  expect(said()).toBe("Song removed");
});

test("an offer to undo goes by itself", async () => {
  showOffers();
  await step("Song removed");
  await pass(15_000);
  await step("Queue cleared");

  // 20 s after the last step, not after the first.
  await pass(19_999);
  expect(said()).toBe("Queue cleared");
  await pass(1);
  expect(said()).toBe("");
  expect(offered()).toBeNull();
});

test.each([
  ["the pointer", fireEvent.pointerEnter, fireEvent.pointerLeave],
  ["the focus", fireEvent.focus, fireEvent.blur],
])(
  "an offer to undo waits while %s is on it, also for a new step",
  async (_, arrive, leave) => {
    showOffers();
    await step("Song removed");

    act(() => {
      arrive(offered()!);
    });
    await pass(60_000);
    await step("Queue cleared");
    await pass(60_000);
    expect(said()).toBe("Queue cleared");

    act(() => {
      leave(offered()!);
    });
    await pass(19_999);
    expect(offered()).not.toBeNull();
    await pass(1);
    expect(offered()).toBeNull();
  },
);

test.each([
  [
    "the focus",
    (button: HTMLElement) => {
      button.focus();
    },
  ],
  [
    "the pointer",
    (button: HTMLElement) => {
      fireEvent.pointerEnter(button);
    },
  ],
])(
  "an offer whose button had %s when the connection was lost still ends",
  async (_, arrive) => {
    showOffers();
    await step("Song removed");
    act(() => {
      arrive(offered()!);
    });

    act(() => {
      store.setState({ connection: "reconnecting" });
    });
    expect(offered()).toBeNull();
    await pass(20_000);
    act(enter.live);

    // It has waited, and now has its whole time.
    await pass(19_999);
    expect(offered()).not.toBeNull();
    await pass(1);
    expect(offered()).toBeNull();
    expect(said()).toBe("");
  },
);

test("the queue's heading takes the focus of an offer that goes", async () => {
  vi.useFakeTimers();
  enter.live();
  answerSteps();
  render(
    <>
      <h2 tabIndex={-1} data-queue-heading="">
        Queue
      </h2>
      <Messages />
    </>,
  );
  await step("Song removed");
  act(() => {
    offered()!.focus();
  });

  await press();

  expect(document.activeElement).toBe(screen.getByRole("heading"));
});

test("a step that changed nothing is not offered", async () => {
  enter.live();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  render(<Messages />);

  await step("Song removed");

  expect(said()).toBe("");
  expect(offered()).toBeNull();
});

test("a step that can no longer be undone is explained", async () => {
  showOffers();
  await step("Song removed");
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 404 })),
  );

  await press();

  expect(said()).toBe("That did not work. Try again.");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(said()).toBe("");
  expect(offered()).toBeNull();
});

test("a failure is shown before an offer to undo", async () => {
  showOffers();
  await step("Song removed");

  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 500 })),
  );
  await act(() => runCommand("play", "playback/play"));
  expect(said()).toBe("That did not work. Try again.");
  expect(offered()).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(said()).toBe("Song removed");
  expect(offered()).not.toBeNull();
});

test("An offer to undo waits behind a failure", async () => {
  showOffers();
  await fail("play", 500);
  answerSteps();
  await step("Queue cleared");
  expect(offered()).toBeNull();
  await pass(60_000);

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(said()).toBe("Queue cleared");
  await pass(20_000);
  expect(offered()).toBeNull();
});

test.each([
  ["Mopidy was busy", 504, '{"sent": false}', true],
  ["there was no answer", 504, '{"sent": true}', true],
  ["the server refused it", 404, null, false],
])(
  "An undo that may still work is offered again (%s)",
  async (_, status, body, again) => {
    showOffers();
    await step("Queue cleared");
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response(body, { status })),
    );

    await press();
    await pass(60_000);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(offered() !== null).toBe(again);
  },
);
