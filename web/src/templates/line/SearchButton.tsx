/** In the bar at the top of a large screen, and in the dock of a small one. */
export function SearchButton({ place }: { place: "bar" | "dock" }) {
  return (
    <div
      data-slot="search"
      className={place === "bar" ? "line-search-bar" : "line-search-dock"}
    />
  );
}
