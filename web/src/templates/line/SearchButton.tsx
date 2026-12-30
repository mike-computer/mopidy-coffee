import { openSearch } from "../../core/search-page";
import { useTooltip } from "../../core/shortcuts";
import { SearchIcon } from "./icons";

/** In the bar at the top of a large screen, and in the dock of a small one. */
export function SearchButton({ place }: { place: "bar" | "dock" }) {
  const tooltip = useTooltip();
  return (
    <div
      data-slot="search"
      className={place === "bar" ? "line-search-bar" : "line-search-dock"}
    >
      <button
        type="button"
        className="line-find-button"
        aria-label="Search"
        title={tooltip("find", "Search")}
        data-opens="search"
        onClick={openSearch}
      >
        <SearchIcon />
        <span className="line-find-word">Search</span>
      </button>
    </div>
  );
}
