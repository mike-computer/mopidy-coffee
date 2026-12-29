import { useLayoutEffect } from "react";

/**
 * Give the whole page, dialogs included, a look's current colours, and tell the
 * browser the colour of its own bars.
 */
export function useRootColours(
  variables: Record<string, string>,
  themeColour: string,
): void {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = themeColour;
    document.head.append(meta);
    for (const [name, value] of Object.entries(variables)) {
      style.setProperty(name, value);
    }
    return () => {
      meta.remove();
      for (const name of Object.keys(variables)) style.removeProperty(name);
    };
  }, [variables, themeColour]);
}
