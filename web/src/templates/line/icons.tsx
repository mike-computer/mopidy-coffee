import type { ReactNode } from "react";

/** A sign of the player: straight strokes, and solid shapes. */
function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg className="line-glyph" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

const solid = (d: string) => <path d={d} fill="currentColor" stroke="none" />;

export const PlayIcon = () => <Glyph>{solid("M7 4v16l13-8z")}</Glyph>;

export const PauseIcon = () => (
  <Glyph>{solid("M6 4h4.500v16H6zM13.500 4H18v16h-4.500z")}</Glyph>
);

export const NextIcon = () => (
  <Glyph>{solid("M4 5v14l11-7zM16.500 5H20v14h-3.500z")}</Glyph>
);

export const PreviousIcon = () => (
  <Glyph>{solid("M20 5v14L9 12zM4 5h3.500v14H4z")}</Glyph>
);

const SPEAKER = "M1 8v8h5l7 6V2L6 8z";

export const VolumeIcon = () => (
  <Glyph>
    {solid(SPEAKER)}
    <path d="M15.500 8.500 19 12l-3.500 3.500M18 4l4 4.500v7L18 20" />
  </Glyph>
);

export const MutedIcon = () => (
  <Glyph>
    {solid(SPEAKER)}
    <path d="M16 8.500l7 7M23 8.500l-7 7" />
  </Glyph>
);

/** The cup of Mopidy Coffee, drawn as a piece of track. */
export const Logo = () => (
  <svg className="line-logo" viewBox="0 0 34 28" aria-hidden="true">
    <path d="M4 2v13l8 8h4l8-8V2M24 6h7v8h-7" />
  </svg>
);

/** Two lines and a station, for "Change look". */
export const LookIcon = () => (
  <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2 7h11l6 10h3M2 17h9" />
    <circle cx="8" cy="7" r="3" />
  </svg>
);

export const SearchIcon = () => (
  <Glyph>
    <circle cx="10.500" cy="10.500" r="6.500" />
    <path d="M15.500 15.500 21 21" />
  </Glyph>
);

export const CrossIcon = () => (
  <Glyph>
    <path d="m5.500 5.500 13 13m0-13-13 13" />
  </Glyph>
);

export const BackIcon = () => (
  <Glyph>
    <path d="M20 12H5m7-7-7 7 7 7" />
  </Glyph>
);

export const FolderIcon = () => (
  <Glyph>
    <path d="M3 5.500h7l2 3h9V19H3z" />
  </Glyph>
);

export const PlaylistIcon = () => (
  <Glyph>
    <path d="M3 6h18M3 12h9M3 18h9" />
    {solid("M15 10.500v10l7-5z")}
  </Glyph>
);

export const OpenIcon = () => (
  <Glyph>
    <path d="m9 5 7 7-7 7" />
  </Glyph>
);

export const NowIcon = () => <Glyph>{solid("M7 4v16l13-8z")}</Glyph>;

export const PlayNextIcon = () => (
  <Glyph>
    <path d="M8 4v16M20 12H9m5-5-5 5 5 5" />
  </Glyph>
);

export const EndIcon = () => (
  <Glyph>
    <path d="M12 3v12m-6-5 6 6 6-6M5 21h14" />
  </Glyph>
);

/*
 * The queue. A station on a line has a hole, in the colour of what is behind it.
 */
const hole = (cx: number, r: number) => (
  <circle className="line-hole" cx={cx} cy="12" r={r} />
);

export const RemoveIcon = () => (
  <Glyph>
    <path d="M6 6l12 12M18 6 6 18" />
  </Glyph>
);

export const MoveIcon = () => (
  <Glyph>
    <path d="M12 3v18M7.500 7.500 12 3l4.500 4.500M7.500 16.500 12 21l4.500-4.500" />
  </Glyph>
);

/* The arrows turn left and right where the queue runs that way. */
const Arrow = ({ d }: { d: string }) => (
  <svg className="line-glyph line-arrow" viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

export const FrontIcon = () => (
  <Arrow d="M5 3.500h14M12 21V8.500m-6 6 6-6 6 6" />
);

export const EarlierIcon = () => <Arrow d="M12 20V4m-7 7 7-7 7 7" />;

export const LaterIcon = () => <Arrow d="M12 4v16m-7-7 7 7 7-7" />;

export const DoneIcon = () => (
  <Glyph>
    <path d="M4 12.500 9.500 18 20 7" />
  </Glyph>
);

export const ShuffleIcon = () => (
  <Glyph>
    <path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3" />
  </Glyph>
);

export const ClearIcon = () => (
  <Glyph>
    <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15" />
  </Glyph>
);

export const RepeatIcon = () => (
  <Glyph>
    <path d="M12 19H7l-4-4V9l4-4h10l4 4v6l-3 3M9 2 6 5l3 3" />
  </Glyph>
);

export const RandomIcon = () => (
  <Glyph>
    <path d="M2 7h4l10 10h6M2 17h4L16 7h6" />
    {hole(11, 2.5)}
  </Glyph>
);

export const SingleIcon = () => (
  <Glyph>
    <path d="M2 12h15M18 5v14" />
    {hole(7, 3)}
  </Glyph>
);

export const ConsumeIcon = () => (
  <Glyph>
    <path d="M2 12h2M7 12h2M15 12h7" />
    {hole(14, 3)}
  </Glyph>
);
