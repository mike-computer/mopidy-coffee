/** Line's search popup: the head in the colour of the line on air. */
import { type Look, SearchPopup } from "../../shared/SearchPopup";
import { Badge } from "./Badge";
import { Cover } from "./Cover";
import {
  AddIcon,
  BackIcon,
  CrossIcon,
  DoneIcon,
  FolderIcon,
  NowIcon,
  OpenIcon,
  PlayNextIcon,
  PlaylistIcon,
  SearchIcon,
} from "./icons";

const look: Look = {
  className: "line-find",
  icons: {
    search: SearchIcon,
    clear: CrossIcon,
    back: BackIcon,
    open: OpenIcon,
    folder: FolderIcon,
    playlist: PlaylistIcon,
    now: NowIcon,
    next: PlayNextIcon,
    end: AddIcon,
    done: DoneIcon,
  },
  Cover,
  Badge,
};

export function Search() {
  return <SearchPopup look={look} />;
}
