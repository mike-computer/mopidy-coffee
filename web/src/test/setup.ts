import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts by itself only with vitest's globals, which are off.
afterEach(cleanup);

// jsdom has neither. As in a browser, `close` is announced a moment later.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  queueMicrotask(() => this.dispatchEvent(new Event("close")));
};

// jsdom has no object URLs.
let objects = 0;
URL.createObjectURL = () => `blob:test/${String(++objects)}`;

// jsdom has no layout to scroll.
Element.prototype.scrollIntoView = function () {};
