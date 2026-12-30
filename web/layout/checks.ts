/**
 * The layout checks of design.md, decision 8. Each returns what is wrong, so
 * that a test expects `[]`; `checks.spec.ts` shows each one failing.
 *
 * The functions given to `page.evaluate` run in the browser and can use nothing
 * from outside themselves.
 */
import type { Page } from "@playwright/test";
import axe from "axe-core";

/**
 * No sideways scroll, every text and box inside its place, nothing on top of
 * anything else and no text cut off without an ellipsis.
 *
 * Boxes inside `acrossLayers` are compared also when they are in different
 * fixed layers, as the parts of one player are.
 */
export function layoutProblems(
  page: Page,
  { acrossLayers = "" } = {},
): Promise<string[]> {
  return page.evaluate(findLayoutProblems, acrossLayers);
}

function findLayoutProblems(acrossLayers: string): string[] {
  type Rect = { left: number; top: number; right: number; bottom: number };
  type Item = {
    element: Element;
    rect: Rect;
    /** What of it shows inside its scrolling container. */
    seen: Rect | null;
    layer: Element | null;
    scroller: Element | null;
    isText: boolean;
  };
  const problems = new Set<string>();
  const modal = document.querySelector("dialog:modal");
  const root = modal ?? document.body;
  const width = document.documentElement.clientWidth;

  const visible = (element: Element) =>
    element.checkVisibility({
      visibilityProperty: true,
      opacityProperty: true,
    }) && !element.closest(".sr-only");
  const isBox = (element: Element) =>
    element.matches("[data-slot], [data-tlid], button, a[href], input");
  const name = (element: Element) => {
    const slot = element.getAttribute("data-slot");
    const tlid = element.getAttribute("data-tlid");
    const text = element.textContent.trim().slice(0, 30);
    return `${element.tagName.toLowerCase()}${slot ? `[${slot}]` : ""}${
      tlid ? `[entry ${tlid}]` : ""
    } "${text}"`;
  };
  const toRect = ({ left, top, right, bottom }: Rect): Rect => ({
    left,
    top,
    right,
    bottom,
  });
  const intersect = (a: Rect, b: Rect): Rect | null => {
    const both = {
      left: Math.max(a.left, b.left),
      top: Math.max(a.top, b.top),
      right: Math.min(a.right, b.right),
      bottom: Math.min(a.bottom, b.bottom),
    };
    return both.right - both.left > 0 && both.bottom - both.top > 0
      ? both
      : null;
  };
  const scrolls = (style: CSSStyleDeclaration) =>
    /auto|scroll/.test(`${style.overflowX} ${style.overflowY}`);
  const shortens = (style: CSSStyleDeclaration) =>
    style.overflowX !== "visible" &&
    (style.textOverflow === "ellipsis" ||
      style.getPropertyValue("-webkit-line-clamp") !== "none");
  const clips = (style: CSSStyleDeclaration) =>
    /hidden|clip/.test(`${style.overflowX} ${style.overflowY}`) ||
    /paint|strict|content/.test(style.contain) ||
    style.contentVisibility === "auto";
  const beyond = (inner: Rect, outer: Rect, vertically = true) =>
    inner.left < outer.left - 1 ||
    inner.right > outer.right + 1 ||
    (vertically &&
      (inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1));

  const layerOf = (element: Element): Element | null => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      // `data-layer` marks what floats over the rest of its dialog, as a
      // message does. Its own text must still be free.
      if (node.tagName === "DIALOG" || node.hasAttribute("data-layer")) {
        return node;
      }
      if (/fixed|sticky/.test(getComputedStyle(node).position)) return node;
    }
    return null;
  };
  /** The nearest scrolling container, from `start` on. */
  const scrollerFrom = (start: Element | null): Element | null => {
    let node = start;
    while (node && node !== document.body) {
      if (scrolls(getComputedStyle(node))) return node;
      node = node.parentElement;
    }
    return null;
  };
  const item = (element: Element, rect: Rect, isText: boolean): Item => {
    const scroller = scrollerFrom(isText ? element : element.parentElement);
    return {
      element,
      rect,
      seen: scroller ? intersect(rect, scroller.getBoundingClientRect()) : rect,
      layer: layerOf(element),
      scroller,
      isText,
    };
  };

  /**
   * In a row that is meant to scroll sideways, and does: its marker alone says
   * nothing, so it is still checked where it does not scroll.
   */
  const meantToScroll = (element: Element) => {
    const row = element.closest("[data-scrolls-sideways]");
    return row !== null && scrolls(getComputedStyle(row));
  };

  /** Inside the page's width, and inside the nearest box or dialog around. */
  const checkInside = (element: Element, rect: Rect, what: string) => {
    if (!meantToScroll(element) && (rect.left < -1 || rect.right > width + 1)) {
      problems.add(`outside the page: ${what}`);
    }
    let vertically = true;
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (scrolls(getComputedStyle(node))) vertically = false;
      // What is scrolled out of such a row is not outside the dialog.
      if (node.matches("[data-scrolls-sideways]") && meantToScroll(node))
        return;
      if (isBox(node) || node.tagName === "DIALOG") {
        if (beyond(rect, node.getBoundingClientRect(), vertically)) {
          problems.add(`outside ${name(node)}: ${what}`);
        }
        return;
      }
    }
  };

  /** The part of a line of text that shows, after deliberate shortening. */
  const shownPart = (element: Element, line: Rect): Rect | null => {
    let rect = line;
    for (
      let node: Element | null = element;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      const own = node.getBoundingClientRect();
      if (scrolls(style)) break;
      if (shortens(style)) {
        // A squeezed box cuts through the lines that it was to show.
        const clamp = Number(style.getPropertyValue("-webkit-line-clamp"));
        if (clamp) {
          const lineHeight = parseFloat(style.lineHeight);
          const padding =
            parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
          const lines = Math.min(
            clamp,
            Math.round((node.scrollHeight - padding) / lineHeight),
          );
          if (node.clientHeight - padding < lines * lineHeight - 2) {
            problems.add(`cut through its lines: ${name(element)}`);
          }
        }
        // Too narrow for a letter and an ellipsis, it says nothing.
        if (
          node.scrollWidth > node.clientWidth + 1 &&
          node.clientWidth < 2.5 * parseFloat(style.fontSize)
        ) {
          problems.add(`shortened to a sliver: ${name(element)}`);
        }
        const part = intersect(rect, own);
        if (!part) return null;
        rect = part;
      } else if (clips(style) && beyond(rect, own)) {
        problems.add(`cut off without an ellipsis: ${name(element)}`);
      }
    }
    return rect;
  };

  const items: Item[] = [];
  for (const element of root.querySelectorAll("*")) {
    if (!isBox(element) || !visible(element)) continue;
    const rect = toRect(element.getBoundingClientRect());
    checkInside(element, rect, name(element));
    items.push(item(element, rect, false));
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || !node.textContent?.trim() || !visible(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      if (line.width === 0) continue;
      // Font boxes are taller than letters.
      const trim = line.height * 0.15;
      const rect = shownPart(element, {
        left: line.left,
        right: line.right,
        top: line.top + trim,
        bottom: line.bottom - trim,
      });
      if (!rect) continue;
      checkInside(element, rect, `text of ${name(element)}`);
      const text = item(element, rect, true);
      items.push(text);

      // Nothing from another layer may lie on the text of a fixed one.
      const x = (rect.left + rect.right) / 2;
      const y = (rect.top + rect.bottom) / 2;
      const { layer, seen } = text;
      // Not in the last pixel: the browser may give it to what lies below.
      if (layer && seen && y >= seen.top && y <= seen.bottom - 1) {
        const hit = document.elementFromPoint(x, y);
        if (hit && !layer.contains(hit)) {
          problems.add(`${name(hit)} covers text of ${name(element)}`);
        }
      }
    }
  }

  if (document.documentElement.scrollWidth > width) {
    problems.add("the page scrolls sideways");
  }
  for (const element of root.querySelectorAll("*")) {
    if (
      scrolls(getComputedStyle(element)) &&
      element.scrollWidth > element.clientWidth &&
      !element.matches("[data-scrolls-sideways]")
    ) {
      problems.add(`${name(element)} scrolls sideways`);
    }
  }

  const comparable = (a: Item, b: Item) => {
    if (a.element === b.element && (a.isText || b.isText)) return false;
    if (a.isText && b.isText) return a.layer === b.layer;
    if (a.isText) {
      return !b.element.contains(a.element) && a.layer === b.layer;
    }
    if (b.isText) return comparable(b, a);
    if (a.element.contains(b.element) || b.element.contains(a.element)) {
      return false;
    }
    return (
      a.layer === b.layer ||
      (acrossLayers !== "" &&
        a.element.closest(acrossLayers) !== null &&
        b.element.closest(acrossLayers) !== null)
    );
  };
  // By their top edges, so that only neighbours are compared.
  items.sort((a, b) => a.rect.top - b.rect.top);
  items.forEach((a, index) => {
    for (let next = index + 1; next < items.length; next++) {
      const b = items[next]!;
      if (b.rect.top >= a.rect.bottom) break;
      // Rows that are scrolled out of sight cover nothing outside.
      const together = a.scroller === b.scroller;
      const first = together ? a.rect : a.seen;
      const second = together ? b.rect : b.seen;
      if (!first || !second || !comparable(a, b)) continue;
      const both = intersect(first, second);
      if (both && both.right - both.left > 2 && both.bottom - both.top > 2) {
        const kind = (i: Item) =>
          (i.isText ? "text of " : "") + name(i.element);
        problems.add(`${kind(a)} overlaps ${kind(b)}`);
      }
    }
  });
  return [...problems];
}

/** Every control is at least 44 px, and a tap on its centre reaches it. */
export function tapProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.querySelector("dialog:modal") ?? document.body;
    const { scrollX, scrollY } = window;
    const problems: string[] = [];
    for (const control of root.querySelectorAll("button, a[href], input")) {
      if (
        !control.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }) ||
        control.closest(".sr-only")
      ) {
        continue;
      }
      control.scrollIntoView({ block: "center", behavior: "instant" });
      const { left, top, width, height } = control.getBoundingClientRect();
      const what = `${control.tagName.toLowerCase()} "${
        control.getAttribute("aria-label") ?? control.textContent.trim()
      }"`;
      if (width < 43.5 || height < 43.5) {
        const size = `${width.toFixed(0)} x ${height.toFixed(0)}`;
        problems.push(`${what} is only ${size} px`);
      }
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      if (!control.contains(hit)) {
        problems.push(`${what} cannot be tapped: something covers it`);
      }
    }
    window.scrollTo(scrollX, scrollY);
    return problems;
  });
}

/**
 * The control that has the focus is in sight: nothing lies on its middle, its
 * upper or its lower edge (WCAG 2.4.11).
 */
export function focusProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const focused = document.activeElement;
    if (!focused || focused === document.body) return [];
    const { left, top, width, height, bottom } =
      focused.getBoundingClientRect();
    const x = left + width / 2;
    const covered = [top + 2, top + height / 2, bottom - 2].some(
      (y) => !focused.contains(document.elementFromPoint(x, y)),
    );
    const name =
      focused.getAttribute("aria-label") ?? focused.textContent.trim();
    return covered ? [`the focused "${name.slice(0, 40)}" is covered`] : [];
  });
}

type Box = { left: number; top: number; width: number; height: number };

/** Where the boxes outside the queue's entries are, to compare with `moved`. */
export function boxes(page: Page): Promise<Record<string, Box>> {
  return page.evaluate(() => {
    const found: Record<string, Box> = {};
    const count: Record<string, number> = {};
    const all = "[data-slot], button, a[href], input";
    for (const element of document.querySelectorAll(all)) {
      if (
        element.closest("[data-tlid], .sr-only") ||
        !element.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        })
      ) {
        continue;
      }
      const slot = element.getAttribute("data-slot");
      // Not by its words: they change with the music.
      const kind = slot
        ? `slot:${slot}`
        : `control:${
            element.closest("[data-slot]")?.getAttribute("data-slot") ?? ""
          }:${element.tagName.toLowerCase()}`;
      count[kind] = (count[kind] ?? 0) + 1;
      const { left, top, width, height } = element.getBoundingClientRect();
      found[`${kind}#${String(count[kind])}`] = { left, top, width, height };
    }
    return found;
  });
}

/** The title's button and "Dismiss" come and go; nothing else may. */
const optional = /^control:(song|notice):/;

export function moved(
  first: Record<string, Box>,
  now: Record<string, Box>,
): string[] {
  const keys = new Set([...Object.keys(first), ...Object.keys(now)]);
  return [...keys].flatMap((key) => {
    const before = first[key];
    const after = now[key];
    if (!before || !after) {
      if (optional.test(key)) return [];
      return [`${key} ${before ? "disappeared" : "appeared"}`];
    }
    const same = (["left", "top", "width", "height"] as const).every(
      (side) => Math.abs(before[side] - after[side]) <= 0.5,
    );
    return same
      ? []
      : [`${key} moved: ${JSON.stringify(before)} ${JSON.stringify(after)}`];
  });
}

/** At least two whole entries between the queue's heading and what is below. */
export function queueRoomProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const heading = [...document.querySelectorAll("h2")].find(
      (element) => element.textContent.trim() === "Queue",
    );
    if (!heading) return ["no heading Queue"];
    const layerOf = (element: Element): Element | null => {
      for (
        let node: Element | null = element;
        node;
        node = node.parentElement
      ) {
        if (/fixed|sticky/.test(getComputedStyle(node).position)) return node;
      }
      return null;
    };
    const head = heading.getBoundingClientRect();
    const own = layerOf(heading);
    // The next fixed part below the heading that would take a tap.
    let limit = document.documentElement.clientHeight;
    for (const element of document.body.querySelectorAll("*")) {
      const layer = layerOf(element);
      if (!layer || layer === own) continue;
      const rect = element.getBoundingClientRect();
      if (
        rect.top >= head.bottom &&
        rect.height > 0 &&
        rect.left < head.right &&
        rect.right > head.left &&
        getComputedStyle(element).pointerEvents !== "none" &&
        element.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        })
      ) {
        limit = Math.min(limit, rect.top);
      }
    }
    const whole = [...document.querySelectorAll("[data-tlid]")].filter(
      (entry) => {
        const rect = entry.getBoundingClientRect();
        if (rect.top < head.bottom - 1 || rect.bottom > limit + 1) {
          return false;
        }
        let node = entry.parentElement;
        for (; node && node !== document.body; node = node.parentElement) {
          if (getComputedStyle(node).overflowY === "visible") continue;
          const clip = node.getBoundingClientRect();
          if (rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1) {
            return false;
          }
        }
        return entry.contains(
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ),
        );
      },
    );
    return whole.length >= 2
      ? []
      : [`only ${String(whole.length)} whole queue entries can be seen`];
  });
}

/** The full text of everything that is shortened inside `root`. */
export function shortenedTexts(page: Page, root = "body"): Promise<string[]> {
  return page.evaluate(
    (root) =>
      [...document.querySelector(root)!.querySelectorAll("*")]
        .filter((element) => {
          const style = getComputedStyle(element);
          return (
            (style.textOverflow === "ellipsis" ||
              style.getPropertyValue("-webkit-line-clamp") !== "none") &&
            element.checkVisibility({
              visibilityProperty: true,
              opacityProperty: true,
            }) &&
            (element.scrollWidth > element.clientWidth + 1 ||
              element.scrollHeight > element.clientHeight + 1)
          );
        })
        .map((element) => element.textContent),
    root,
  );
}

/** How many queue entries the browser lays out. */
export function laidOutEntries(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll("[data-tlid]")].filter((entry) =>
        entry.firstElementChild?.checkVisibility({
          contentVisibilityAuto: true,
        }),
      ).length,
  );
}

/** What axe finds wrong with colours, and what it cannot decide. */
export async function contrastProblems(page: Page): Promise<string[]> {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async () => {
    const { axe: run } = window as unknown as { axe: typeof axe };
    const results = await run.run(document, { runOnly: ["color-contrast"] });
    return [...results.violations, ...results.incomplete].flatMap(({ nodes }) =>
      nodes.map(({ html, any }) => `${html}: ${any[0]?.message ?? ""}`),
    );
  });
}

/** The letters that no loaded font file of this family covers. */
export function missingLetters(
  page: Page,
  family: string,
  letters: string,
): Promise<string[]> {
  return page.evaluate(
    async ([family, letters]) => {
      await document.fonts.load(`16px "${family}"`, letters);
      // "U+0-FF, U+131", or "U+4??" for a whole block.
      const ranges = [...document.fonts]
        .filter(
          (face) =>
            face.status === "loaded" &&
            face.family.replaceAll('"', "") === family,
        )
        .flatMap((face) => face.unicodeRange.split(","))
        .map((range) => {
          const [from = "", to = from] = range.trim().slice(2).split("-");
          return [
            parseInt(from.replaceAll("?", "0"), 16),
            parseInt(to.replaceAll("?", "F"), 16),
          ] as const;
        });
      return [...new Set(letters)].filter((letter) => {
        const code = letter.codePointAt(0)!;
        return (
          letter.trim() !== "" &&
          !ranges.some(([from, to]) => code >= from && code <= to)
        );
      });
    },
    [family, letters] as const,
  );
}

/** Animations and transitions that are still to be seen. */
export function longAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document.getAnimations().flatMap((animation) => {
      const duration = Number(
        animation.effect?.getComputedTiming().activeDuration,
      );
      if (duration <= 10) return [];
      const effect = animation.effect as KeyframeEffect;
      return [`${effect.target?.tagName ?? "?"} for ${String(duration)} ms`];
    }),
  );
}

/** Which pixels of `#frame` are darker than half, row by row. */
async function darkPixels(page: Page): Promise<boolean[][]> {
  const png = await page.locator("#frame").screenshot();
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    return Array.from({ length: image.height }, (_, y) =>
      Array.from({ length: image.width }, (_, x) => {
        const i = (y * image.width + x) * 4;
        return pixels[i]! + pixels[i + 1]! + pixels[i + 2]! < 3 * 128;
      }),
    );
  }, png.toString("base64"));
}

/**
 * Whether shortening cuts `#box`, black on white in `#frame`: it is painted as
 * it is and with nothing cut, and the two should look the same.
 */
export async function cutPixels(page: Page): Promise<number> {
  const shortened = await darkPixels(page);
  const uncut = await page.addStyleTag({
    content:
      "#box { overflow: visible !important; clip-path: none !important }",
  });
  const whole = await darkPixels(page);
  await uncut.evaluate((style: Element) => {
    style.remove();
  });
  return whole.flatMap((row, y) =>
    row.filter((dark, x) => dark !== shortened[y]?.[x]),
  ).length;
}

/**
 * Rows of dark pixels below the "H" that starts the second line of `#box`:
 * what shows of a hidden line.
 */
export async function darkRowsBelowH(page: Page): Promise<number> {
  const h = await page.evaluate(() => {
    const frame = document.querySelector("#frame")!.getBoundingClientRect();
    const text = document.querySelector("#box")!.firstChild as Text;
    const range = document.createRange();
    const index = text.data.indexOf("H");
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    const { left, right, top, height } = range.getBoundingClientRect();
    return {
      from: Math.floor(left - frame.left),
      to: Math.ceil(right - frame.left),
      middle: Math.round(top + height / 2 - frame.top),
    };
  });
  const rows = await darkPixels(page);
  let y = h.middle;
  while (rows[y]?.slice(h.from, h.to).includes(true)) y++;
  return rows.slice(y).filter((row) => row.includes(true)).length;
}
