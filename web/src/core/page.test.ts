import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { snapshot } from "../test/messages";
import { closePage, usePage, useShowCurrent } from "./page";
import { applyMessage } from "./store";

/** Follow a link, as a user does, and wait until the page has noticed. */
async function follow(page: { current: string }, name: string) {
  act(() => {
    window.location.hash = `#/${name}`;
  });
  await waitFor(() => {
    expect(page.current).toBe(name);
  });
}

const back = () => {
  act(() => {
    window.history.back();
  });
};

test("the back button closes the queue", async () => {
  const { result } = renderHook(() => usePage());
  expect(result.current).toBe("");
  await follow(result, "queue");

  back();

  await waitFor(() => {
    expect(result.current).toBe("");
  });
});

test("closing the queue leaves no extra history", async () => {
  const { result } = renderHook(() => usePage());
  await follow(result, "earlier");
  await follow(result, "");
  await follow(result, "queue");

  act(closePage);
  await waitFor(() => {
    expect(result.current).toBe("");
  });
  back();

  await waitFor(() => {
    expect(result.current).toBe("earlier");
  });
});

test("the queue can be opened by its address", async () => {
  // As the browser starts it: no hash change, and so no mark.
  window.history.replaceState(null, "", "#/queue");
  const entries = window.history.length;
  const { result } = renderHook(() => usePage());
  expect(result.current).toBe("queue");

  act(closePage);

  await waitFor(() => {
    expect(result.current).toBe("");
  });
  expect(window.location.hash).toBe("#/");
  expect(window.history.length).toBe(entries);
});

test("the queue shows the current song again after the state was lost", () => {
  let shown = 0;
  renderHook(() => {
    useShowCurrent(() => {
      shown += 1;
    });
  });
  const send = (message = snapshot()) => {
    act(() => {
      applyMessage(message);
    });
  };
  send();
  expect(shown).toBe(1);

  // A server that restarts has no state at first, and the list is emptied.
  send(snapshot({ state: null }));
  send();

  expect(shown).toBe(2);
});

test("two calls to close the page in a row go back once", async () => {
  const { result } = renderHook(() => usePage());
  await follow(result, "queue");
  const back = vi.spyOn(window.history, "back");

  act(() => {
    closePage();
    closePage();
  });

  expect(back).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(result.current).toBe("");
  });

  // Once it has arrived, a page can be closed again.
  await follow(result, "queue");
  act(closePage);
  expect(back).toHaveBeenCalledTimes(2);
  await waitFor(() => {
    expect(result.current).toBe("");
  });
  back.mockRestore();
});
