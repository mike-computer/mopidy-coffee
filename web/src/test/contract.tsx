/**
 * The contract of the templates: what each look shows and does, whatever its
 * design. A test file calls `describeTemplates` to run its tests for every one.
 */
import { act, render, type RenderResult } from "@testing-library/react";
import { afterEach, beforeEach, describe } from "vitest";

import { App } from "../App";
import { closeDialog } from "../core/dialog";
import { forgetAdded } from "../core/add";
import { clearRecent, clearSearch } from "../core/search";
import { store } from "../core/store";
import { startTemplates, templates } from "../core/template";
import { loaders } from "../templates";

const registered = templates.map(({ id }) => id);

export function describeTemplates(
  name: string,
  body: (show: () => Promise<RenderResult>) => void,
): void {
  describe.each(registered)(`%s: ${name}`, (id) => {
    beforeEach(() => {
      localStorage.clear();
      localStorage.setItem("mopidy-coffee.template", id);
      window.history.replaceState(null, "", "#/");
      store.setState(store.getInitialState(), true);
      clearSearch();
      clearRecent();
      forgetAdded();
    });
    afterEach(() => {
      closeDialog();
    });

    body(async () => {
      const view = render(<App />);
      await act(() => startTemplates(loaders));
      return view;
    });
  });
}
