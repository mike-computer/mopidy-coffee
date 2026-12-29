import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { entry, snapshot, state } from "../test/messages";
import {
  applyMessage,
  selectStatus,
  store,
  useAppState,
  useAppStatus,
} from "./store";

beforeEach(() => {
  store.setState(store.getInitialState(), true);
});

test("an update changes only its sections", () => {
  applyMessage(snapshot({ state: state({ queue: [entry(1)] }) }));
  const before = store.getState().player;

  applyMessage({ type: "update", mixer: { volume: 65, mute: true } });

  const after = store.getState().player;
  expect(after?.mixer).toEqual({ volume: 65, mute: true });
  expect(after?.playback).toBe(before?.playback);
  expect(after?.options).toBe(before?.options);
  expect(after?.queue).toBe(before?.queue);
});

test("an update that does not mention busy leaves it as it is", () => {
  applyMessage(snapshot({ busy: true }));

  applyMessage({ type: "update", mixer: { volume: 65, mute: false } });

  expect(selectStatus(store.getState())).toBe("busy");
});

test("a snapshot replaces everything", () => {
  applyMessage(
    snapshot({ busy: true, state: state({ queue: [entry(1), entry(2)] }) }),
  );

  applyMessage(snapshot({ state: state({ queue: [entry(3)] }) }));
  expect(store.getState().busy).toBe(false);
  expect(store.getState().player?.queue).toEqual([entry(3)]);

  applyMessage(snapshot({ state: null }));
  expect(store.getState().player).toBeNull();
});

test("an update before any state is known does not invent the rest", () => {
  applyMessage(snapshot({ state: null }));

  applyMessage({
    type: "update",
    busy: true,
    mixer: { volume: 65, mute: false },
  });

  expect(store.getState().player).toBeNull();
  expect(store.getState().busy).toBe(true);
});

test("a volume change does not re-render the queue", () => {
  const queueRendered = vi.fn();
  const volumeRendered = vi.fn();
  function Queue() {
    queueRendered();
    return <p>{useAppState((app) => app.player?.queue.length)} songs</p>;
  }
  function Volume() {
    volumeRendered();
    return <p>Volume {useAppState((app) => app.player?.mixer.volume)}</p>;
  }
  applyMessage(snapshot());
  render(
    <>
      <Queue />
      <Volume />
    </>,
  );

  act(() => {
    applyMessage({ type: "update", mixer: { volume: 65, mute: false } });
  });

  expect(screen.getByText("Volume 65")).toBeTruthy();
  expect(volumeRendered).toHaveBeenCalledTimes(2);
  expect(queueRendered).toHaveBeenCalledTimes(1);
});

test("there is exactly one status at a time", () => {
  function Status() {
    return <output>{useAppStatus()}</output>;
  }
  render(<Status />);
  const status = () => screen.getByRole("status").textContent;
  expect(status()).toBe("connecting");

  act(() => {
    applyMessage(snapshot({ state: null, busy: true }));
  });
  expect(status()).toBe("waiting");

  act(() => {
    applyMessage(snapshot({ busy: true }));
  });
  expect(status()).toBe("busy");

  act(() => {
    applyMessage({ type: "update", busy: false });
  });
  expect(status()).toBe("live");

  act(() => {
    store.setState({ connection: "reconnecting" });
  });
  expect(status()).toBe("reconnecting");
});
