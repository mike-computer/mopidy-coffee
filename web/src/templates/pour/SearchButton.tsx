import { openSearch } from "../../core/search-page";
import { useTooltip } from "../../core/shortcuts";
import { SearchIcon } from "./icons";

export function SearchButton() {
  const tooltip = useTooltip();
  return (
    <div data-slot="search" className="pour-search">
      <button
        type="button"
        className="pour-find-button"
        title={tooltip("find", "Search")}
        data-opens="search"
        onClick={openSearch}
      >
        <SearchIcon />
        <span>
          Find a song<span className="pour-find-more">, artist or album</span>
        </span>
      </button>
    </div>
  );
}
