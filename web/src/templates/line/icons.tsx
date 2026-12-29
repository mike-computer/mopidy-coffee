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
