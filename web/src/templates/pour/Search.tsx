/** Pour's search popup: paper, round field and buttons. */
import { type Look, SearchPopup } from "../../shared/SearchPopup";
import { Cover } from "./Cover";
import {
  AddIcon,
  BackIcon,
  ClearIcon,
  CloseIcon,
  DoneIcon,
  FolderIcon,
  OpenIcon,
  PlayIcon,
  PlayNextIcon,
  QueueIcon,
  SearchIcon,
} from "./icons";

const look: Look = {
  className: "pour-find",
  icons: {
    search: SearchIcon,
    clear: ClearIcon,
    close: CloseIcon,
    back: BackIcon,
    open: OpenIcon,
    folder: FolderIcon,
    playlist: QueueIcon,
    now: PlayIcon,
    next: PlayNextIcon,
    end: AddIcon,
    done: DoneIcon,
  },
  Cover,
};

export function Search() {
  return <SearchPopup look={look} />;
}
