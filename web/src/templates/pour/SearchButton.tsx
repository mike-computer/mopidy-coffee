import { openSearch } from "../../core/search-page";
import { SearchIcon } from "./icons";

export function SearchButton() {
  return (
    <div data-slot="search" className="pour-search">
      <button
        type="button"
        className="pour-find-button"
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
