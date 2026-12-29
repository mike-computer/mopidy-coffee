import type { TemplateId, TemplateModule } from "./core/template";

/** The only place that imports templates, so that each one is its own file. */
export const loaders: Record<TemplateId, () => Promise<TemplateModule>> = {
  pour: () => import("./templates/pour"),
  line: () => import("./templates/line"),
};
