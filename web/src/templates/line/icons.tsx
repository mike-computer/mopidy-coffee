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

export const DoneIcon = () => (
  <Glyph>
    <path d="m4 12.500 5 5L20 6.500" />
  </Glyph>
);
