import "./index.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { startConnection } from "./core/connection";
import { startCovers } from "./core/covers";
import { startTemplates } from "./core/template";
import { loaders } from "./templates";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

startConnection();
startCovers();
void startTemplates(loaders);
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
