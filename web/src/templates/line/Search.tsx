/** Line's search popup: the head in the colour of the line on air. */
import { type Look, SearchPopup } from "../../shared/SearchPopup";
import { Badge } from "./Badge";
import { Cover } from "./Cover";
import {
  BackIcon,
  CrossIcon,
  DoneIcon,
  FolderIcon,
  EndIcon,
  NowIcon,
  OpenIcon,
  PlayNextIcon,
  PlaylistIcon,
  SearchIcon,
} from "./icons";
import { lines } from "./schemes";
import { sourceOf } from "./sources";

const look: Look = {
  className: "line-find",
  icons: {
    search: SearchIcon,
    clear: CrossIcon,
    close: CrossIcon,
    back: BackIcon,
    open: OpenIcon,
    folder: FolderIcon,
    playlist: PlaylistIcon,
    now: NowIcon,
    next: PlayNextIcon,
    end: EndIcon,
    done: DoneIcon,
  },
  Cover,
  words: { now: "Now", next: "Next", end: "End" },
  Badge,
  sourceColour: (id) => lines[sourceOf(`${id}:`).line]!.colour,
};

export function Search() {
  return <SearchPopup look={look} />;
}
