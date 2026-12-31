import { act, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "../App";
import { FakeEventSource } from "../test/fake-event-source";
import { findAxeViolations } from "../test/axe";
import { entry, snapshot, state } from "../test/messages";
import { startConnection } from "./connection";
import { store, useAppState } from "./store";
import {
  chooseTemplate,
  startTemplates,
  type TemplateId,
  type TemplateModule,
} from "./template";

const KEY = "mopidy-coffee.template";

function look(name: string): ComponentType {
  return function Look() {
    const title = useAppState(
      ({ player }) => player?.playback.current?.title ?? "",
    );
    const queued = useAppState(({ player }) => player?.queue.length ?? 0);
    return (
      <main>
        <h1>{name}</h1>
        <p>{title}</p>
        <p>{queued} queued</p>
      </main>
    );
  };
}

/** A load that the test finishes, so that it decides what arrives last. */
function deferred() {
  let resolve: (module: TemplateModule) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<TemplateModule>((onLoad, onFail) => {
    resolve = onLoad;
    reject = onFail;
  });
  return { promise, resolve, reject };
}

const modules = {
  pour: { default: look("Pour"), Cover: () => null },
  line: { default: look("Line"), Cover: () => null },
};

function fakeLoaders() {
  return {
    pour: vi.fn(() => Promise.resolve<TemplateModule>(modules.pour)),
    line: vi.fn(() => Promise.resolve<TemplateModule>(modules.line)),
  };
}

const shown = () => screen.queryByRole("heading")?.textContent ?? null;

async function open(loaders = fakeLoaders()) {
  const view = render(<App />);
  await act(() => startTemplates(loaders));
  return { ...view, loaders };
}

const choose = (id: TemplateId) => act(() => chooseTemplate(id));

/** The page is closed and opened again. */
async function visitAgain(view: { unmount: () => void }) {
  view.unmount();
  delete document.documentElement.dataset.template;
  return open();
}

function expectLoadError() {
  return vi.spyOn(console, "error").mockImplementation(() => {});
}

beforeEach(() => {
  localStorage.clear();
  store.setState(store.getInitialState(), true);
  document.documentElement.dataset.defaultTemplate = "pour";
});

afterEach(() => {
  delete document.documentElement.dataset.template;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("nothing is drawn before the look is loaded", async () => {
  const pour = deferred();
  const { container } = render(<App />);
  let started: Promise<void> | undefined;
  act(() => {
    started = startTemplates({ ...fakeLoaders(), pour: () => pour.promise });
  });
  expect(container.innerHTML).toBe("");

  await act(async () => {
    pour.resolve(modules.pour);
    await started;
  });
  expect(shown()).toBe("Pour");
  expect(document.documentElement.dataset.template).toBe("pour");
});

test("the look changes without a reload", async () => {
  FakeEventSource.install();
  const stop = startConnection();
  await open();
  const song = entry(1, { title: "Black Coffee" });
  act(() => {
    FakeEventSource.latest.send(
      snapshot({
        state: state({
          playback: {
            state: "paused",
            current: song,
            positionMs: 0,
            streamTitle: null,
          },
          queue: [song, entry(2)],
        }),
      }),
    );
  });

  await choose("line");

  expect(shown()).toBe("Line");
  expect(document.documentElement.dataset.template).toBe("line");
  expect(screen.getByText("Black Coffee")).toBeTruthy();
  expect(screen.getByText("2 queued")).toBeTruthy();
  expect(FakeEventSource.instances).toHaveLength(1);
  stop();
});

test("the last look chosen wins", async () => {
  const line = deferred();
  const loaders = { ...fakeLoaders(), line: vi.fn(() => line.promise) };
  await open(loaders);
  let slow: Promise<void> | undefined;
  act(() => {
    slow = chooseTemplate("line");
  });
  await choose("pour");

  await act(async () => {
    line.resolve(modules.line);
    await slow;
  });

  expect(shown()).toBe("Pour");
  expect(localStorage.getItem(KEY)).toBe("pour");
});

test("the chosen look is used on the next visit", async () => {
  const view = await open();
  await choose("line");
  document.documentElement.dataset.defaultTemplate = "pour";

  await visitAgain(view);

  expect(shown()).toBe("Line");
});

test("a visit without a choice remembers nothing", async () => {
  await open();

  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each(["", "{", "sleeves", "toString"])(
  "an unknown remembered look is ignored (%j)",
  async (value) => {
    document.documentElement.dataset.defaultTemplate = "line";
    localStorage.setItem(KEY, value);

    await open();

    expect(shown()).toBe("Line");
    expect(localStorage.getItem(KEY)).toBe(value);
  },
);

test("an unknown default falls back to the first look", async () => {
  delete document.documentElement.dataset.defaultTemplate;

  await open();

  expect(shown()).toBe("Pour");
});

test("blocked storage does not break the page", async () => {
  const refuse = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);

  await open();
  expect(shown()).toBe("Pour");

  await choose("line");
  expect(shown()).toBe("Line");
});

test("a device with another choice never sees the default", async () => {
  localStorage.setItem(KEY, "line");

  const { loaders } = await open();

  expect(shown()).toBe("Line");
  expect(loaders.pour).not.toHaveBeenCalled();
});

test("a failed change keeps the current look", async () => {
  const logged = expectLoadError();
  const line = () => Promise.reject(new Error("offline"));
  const view = await open({ ...fakeLoaders(), line: vi.fn(line) });
  await choose("pour");

  await choose("line");

  expect(shown()).toBe("Pour");
  expect(localStorage.getItem(KEY)).toBe("pour");
  expect(logged).toHaveBeenCalledTimes(1);
  await visitAgain(view);
  expect(shown()).toBe("Pour");
});

test("choosing the look again retries it", async () => {
  expectLoadError();
  const loaders = fakeLoaders();
  loaders.line.mockRejectedValueOnce(new Error("offline"));
  await open(loaders);
  await choose("line");

  await choose("line");

  expect(loaders.line).toHaveBeenCalledTimes(2);
  expect(shown()).toBe("Line");
});

test("a first look that cannot be loaded is explained", async () => {
  expectLoadError();
  const { container } = await open({
    ...fakeLoaders(),
    pour: vi.fn(() => Promise.reject(new Error("offline"))),
  });

  expect(shown()).toBe("Mopidy Coffee could not load completely.");
  expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
  expect(await findAxeViolations(container)).toEqual([]);
});
