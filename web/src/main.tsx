import "./index.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { startConnection } from "./core/connection";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

startConnection();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
