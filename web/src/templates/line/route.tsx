/**
 * The route: each row draws its own piece of the line, from the previous
 * entry's lane to its own, past its station and towards the next one. A change
 * of lane is a 45 degree jog of which each of the two rows draws half, so
 * nothing is measured and no code runs on resize.
 *
 * There are two sets, going down for small screens and across for large ones;
 * `line.css` shows one.
 */
import type { CSSProperties } from "react";

import { lines } from "./schemes";

/** Where each lane runs: from the left going down, from the top going across. */
const lanes = {
  down: (line: number) => 18 + 11 * (line % 4),
  across: (line: number) => 12 + 8 * (line % 4),
};
type Way = keyof typeof lanes;

const classes = {
  down: "line-way line-down",
  across: "line-way line-across",
};
const halves = {
  in: { track: "line-track line-in", jog: "line-jog line-jog-in" },
  out: { track: "line-track line-out", jog: "line-jog line-jog-out" },
};

/** Length of a jog's box, and how far its ends reach past the row's edge. */
const BOX = 24;
const PAST = 10;

/** A jog from or to the middle of two lanes at the edge of the row. */
function jogPath(way: Way, end: "in" | "out", own: number, other: number) {
  const middle = (own + other) / 2;
  const run = Math.abs(own - middle);
  const side = Math.sign(own - middle);
  const points: [across: number, along: number][] =
    end === "in"
      ? [
          [middle - side * PAST, -PAST],
          [middle, 0],
          [own, run],
          [own, BOX],
        ]
      : [
          [own, 0],
          [own, BOX - run],
          [middle, BOX],
          [middle - side * PAST, BOX + PAST],
        ];
  return `M${points
    .map(([across, along]) =>
      way === "down"
        ? `${String(across)} ${String(along)}`
        : `${String(along)} ${String(across)}`,
    )
    .join("L")}`;
}

/** One half of a row's track: the straight part and the jog at the edge. */
function Half({
  way,
  end,
  line,
  other,
}: {
  way: Way;
  end: "in" | "out";
  line: number;
  /** The neighbour's line. */
  other: number;
}) {
  const own = lanes[way](line);
  const run = Math.abs(own - lanes[way](other)) / 2;
  return (
    <>
      <div
        className={halves[end].track}
        style={{ "--run": `${String(run)}px` } as CSSProperties}
      />
      <svg className={halves[end].jog} data-jog={`${way}-${end}`}>
        <path d={jogPath(way, end, own, lanes[way](other))} />
      </svg>
    </>
  );
}

export function colours(line: number): CSSProperties {
  const { colour, on, pale } = lines[line]!;
  return { "--c": colour, "--on": on, "--pale": pale } as CSSProperties;
}

function position(way: Way, line: number): CSSProperties {
  return { "--own": `${String(lanes[way](line))}px` } as CSSProperties;
}

/**
 * Where the train of this row runs, in both directions, and how much of the
 * row's end its jog towards the next one takes.
 */
export function trainLane(line: number, after: number | null): CSSProperties {
  const run = (way: Way) =>
    after === null ? 0 : Math.abs(lanes[way](line) - lanes[way](after)) / 2;
  return {
    "--down": `${String(lanes.down(line))}px`,
    "--across": `${String(lanes.across(line))}px`,
    "--down-run": `${String(run("down"))}px`,
    "--across-run": `${String(run("across"))}px`,
  } as CSSProperties;
}

export function Route({
  line,
  before,
  after,
}: {
  line: number;
  /** The lines of the neighbours, null at the ends of the queue. */
  before: number | null;
  after: number | null;
}) {
  return (
    <div className="line-route" aria-hidden="true">
      {(["down", "across"] as const).map((way) => (
        <div key={way} className={classes[way]} style={position(way, line)}>
          {before !== null && (
            <Half way={way} end="in" line={line} other={before} />
          )}
          {after !== null ? (
            <Half way={way} end="out" line={line} other={after} />
          ) : (
            // Up to the buffer of the next piece.
            <div className="line-track line-out" />
          )}
          <span className="line-leg" />
          <span className="line-station">
            <span />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The straight piece beside a heading between two rows, where their two halves
 * of a jog meet.
 */
export function Through({ before, line }: { before: number; line: number }) {
  const middle = (lanes.down(before) + lanes.down(line)) / 2;
  return (
    <span
      aria-hidden="true"
      className="line-through"
      style={
        { ...colours(line), "--own": `${String(middle)}px` } as CSSProperties
      }
    />
  );
}

/** Where the line ends, after the last entry. */
export function Buffer({ line }: { line: number }) {
  return (
    <div className="line-route" aria-hidden="true" style={colours(line)}>
      {(["down", "across"] as const).map((way) => (
        <div key={way} className={classes[way]} style={position(way, line)}>
          <div className="line-track line-in" />
          <span className="line-buffer" />
        </div>
      ))}
    </div>
  );
}
