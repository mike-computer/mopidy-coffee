import axe from "axe-core";

/**
 * Accessibility violations in rendered UI, one readable line each.
 *
 * jsdom has no layout, so this cannot judge colour contrast or target size.
 */
export async function findAxeViolations(element: Element): Promise<string[]> {
  const { violations } = await axe.run(element, {
    rules: { "color-contrast": { enabled: false } },
  });
  return violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ html }) => `${id}: ${help}: ${html}`),
  );
}
