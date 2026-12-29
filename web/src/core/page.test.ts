import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";

import { closePage, usePage } from "./page";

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
