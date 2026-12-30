/** Pour's search popup: paper, round field and buttons. */
import { type Look, SearchPopup } from "../../shared/SearchPopup";
import { Cover } from "./Cover";
import { BackIcon, ClearIcon, CloseIcon, OpenIcon, SearchIcon } from "./icons";

const look: Look = {
  className: "pour-find",
  icons: {
    search: SearchIcon,
    clear: ClearIcon,
    close: CloseIcon,
    back: BackIcon,
    open: OpenIcon,
  },
  Cover,
};

export function Search() {
  return <SearchPopup look={look} />;
}
