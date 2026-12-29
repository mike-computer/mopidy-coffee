import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts by itself only with vitest's globals, which are off.
afterEach(cleanup);
