import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// As the server writes it into the page.
document.documentElement.dataset["jumps"] = "now next";
document.documentElement.dataset["again"] = "add";

// Testing Library unmounts by itself only with vitest's globals, which are off.
afterEach(cleanup);

// jsdom has neither. As in a browser, `close` is announced a moment later, a
// modal dialog takes the focus, and gives it back when what had it still stands.
const openers = new WeakMap<HTMLDialogElement, Element | null>();
HTMLDialogElement.prototype.showModal = function () {
  openers.set(this, document.activeElement);
  this.open = true;
  this.querySelector<HTMLElement>("button, [href], input")?.focus();
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  const opener = openers.get(this);
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  queueMicrotask(() => this.dispatchEvent(new Event("close")));
};

// jsdom does not lay out, so it has no `scrollTo` and knows of no pointer.
Element.prototype.scrollTo = function (this: Element, options?: unknown) {
  this.scrollTop = (options as ScrollToOptions).top ?? 0;
};
window.matchMedia = (media) =>
  Object.assign(new EventTarget(), {
    media,
    matches: false,
  }) as MediaQueryList;

// jsdom has no object URLs.
let objects = 0;
URL.createObjectURL = () => `blob:test/${String(++objects)}`;
URL.revokeObjectURL = () => {};

// jsdom watches nothing: no element comes into sight or changes its size.
class Inert {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.IntersectionObserver = Inert as unknown as typeof IntersectionObserver;
window.ResizeObserver = Inert;

// jsdom has no layout to scroll, or to find anything at a point of.
Element.prototype.scrollIntoView = function () {};
Document.prototype.elementsFromPoint = () => [];
