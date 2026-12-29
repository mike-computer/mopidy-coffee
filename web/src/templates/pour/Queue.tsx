/** The queue: a sheet on small screens, always open on large ones. */
import type { RefObject } from "react";

import { closePage } from "../../core/page";
import { CloseIcon } from "./icons";
import { Modes } from "./Modes";
import { QueueList } from "./QueueList";
import { QueueTools } from "./QueueTools";

export function Queue({
  heading,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <section className="pour-queue" aria-labelledby="pour-queue-heading">
      <div className="pour-edge" aria-hidden="true" />
      <header className="pour-queue-head">
        <h2
          id="pour-queue-heading"
          ref={heading}
          tabIndex={-1}
          data-queue-heading
        >
          Queue
        </h2>
        <QueueTools />
        <Modes />
        <button
          type="button"
          className="pour-close"
          aria-label="Close queue"
          onClick={closePage}
        >
          <CloseIcon />
        </button>
      </header>
      <QueueList />
    </section>
  );
}
