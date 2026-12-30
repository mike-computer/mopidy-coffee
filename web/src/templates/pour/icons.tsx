import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="pour-icon" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Two drops of ink, for "Change look". */
export const LookIcon = () => (
  <Icon>
    <path d="M9 3.500c2.600 3.100 4.500 5.500 4.500 8a4.500 4.500 0 0 1-9 0c0-2.500 1.900-4.900 4.500-8z" />
    <path d="M16.500 11c1.800 2.200 3 3.900 3 5.600a3 3 0 0 1-6 0" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="m5.500 9 6.500 6.500L18.500 9" />
  </Icon>
);

export const QueueIcon = () => (
  <Icon>
    <path d="M4 6h16M4 12h10M4 18h7" />
    <path d="m16.500 14.500 4 2.500-4 2.500z" fill="currentColor" />
  </Icon>
);

export const PlayIcon = () => (
  <Icon>
    <path
      d="M7.5 4.6c0-1 1.1-1.6 2-1.1l10.6 7.2c.9.6.9 1.9 0 2.5L9.500 20.500c-.9.5-2-.1-2-1.100z"
      fill="currentColor"
      stroke="none"
    />
  </Icon>
);

export const PauseIcon = () => (
  <Icon>
    <path
      d="M7.200 4h1.600c.9 0 1.700.7 1.700 1.700v12.600c0 1-.8 1.700-1.700 1.700H7.200c-1 0-1.700-.7-1.700-1.700V5.700C5.500 4.700 6.200 4 7.200 4zm8 0h1.600c1 0 1.700.7 1.700 1.700v12.600c0 1-.7 1.700-1.700 1.700h-1.600c-.9 0-1.700-.7-1.700-1.700V5.700c0-1 .8-1.700 1.700-1.700z"
      fill="currentColor"
      stroke="none"
    />
  </Icon>
);

export const NextIcon = () => (
  <Icon>
    <path
      d="M5 5.800c0-1 1.100-1.500 1.900-1l8.600 6.100c.7.600.7 1.600 0 2.200L6.900 19.200c-.8.5-1.900 0-1.900-1z"
      fill="currentColor"
      stroke="none"
    />
    <path d="M19 5v14" />
  </Icon>
);

export const PreviousIcon = () => (
  <Icon>
    <path
      d="M19 5.800c0-1-1.100-1.500-1.900-1l-8.600 6.100c-.7.600-.7 1.600 0 2.200l8.600 6.100c.8.5 1.900 0 1.900-1z"
      fill="currentColor"
      stroke="none"
    />
    <path d="M5 5v14" />
  </Icon>
);

export const VolumeIcon = () => (
  <Icon>
    <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />
    <path d="M15.500 9.200a4 4 0 0 1 0 5.600M18 6.500a7.800 7.800 0 0 1 0 11" />
  </Icon>
);

export const MutedIcon = () => (
  <Icon>
    <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />
    <path d="m16 9.500 5 5m0-5-5 5" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon>
    <path d="M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.300 15.300 20 20" />
  </Icon>
);

export const ClearIcon = () => (
  <Icon>
    <path d="m6.500 6.500 11 11m0-11-11 11" />
  </Icon>
);

export const BackIcon = () => (
  <Icon>
    <path d="M19 12H5.500m6-6.500L5 12l6.500 6.500" />
  </Icon>
);

export const FolderIcon = () => (
  <Icon>
    <path d="M3.500 7.500c0-1.100.9-2 2-2h4l2.200 2.500h6.800c1.100 0 2 .9 2 2v7c0 1.100-.9 2-2 2h-13c-1.100 0-2-.9-2-2z" />
  </Icon>
);

export const OpenIcon = () => (
  <Icon>
    <path d="m9 5.500 6.500 6.500L9 18.500" />
  </Icon>
);

export const PlayNextIcon = () => (
  <Icon>
    <path d="M4 6h16M11 12h9M11 18h9" />
    <path d="m4 11.500 4 3-4 3z" fill="currentColor" />
  </Icon>
);

export const AddIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

/* The queue. */

export const RemoveIcon = () => (
  <Icon>
    <path d="m6 6 12 12M18 6 6 18" />
  </Icon>
);

export const MoveIcon = () => (
  <Icon>
    <path d="M5 9h14M5 15h14" />
  </Icon>
);

export const FrontIcon = () => (
  <Icon>
    <path d="M6 3.500h12M12 21V8.500m-6 6 6-6 6 6" />
  </Icon>
);

export const EarlierIcon = () => (
  <Icon>
    <path d="M12 19V5m-6 6 6-6 6 6" />
  </Icon>
);

export const LaterIcon = () => (
  <Icon>
    <path d="M12 5v14m-6-6 6 6 6-6" />
  </Icon>
);

export const DoneIcon = () => (
  <Icon>
    <path d="m5 12.500 4.500 4.500L19 7.500" />
  </Icon>
);

export const RepeatIcon = () => (
  <Icon>
    <path d="M4 11V9.500a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 13v1.500a3 3 0 0 1-3 3H5m3 3-3-3 3-3" />
  </Icon>
);

export const RandomIcon = () => (
  <Icon>
    <path d="M4 7h2.500c4.500 0 6 10 10.500 10h2.500m-2.500-2.500 2.500 2.500-2.500 2.500M4 17h2.500c1.300 0 2.400-.8 3.300-2M13.500 9c1-1.200 2-2 3.500-2h2.500M17 4.500 19.500 7 17 9.500" />
  </Icon>
);

export const SingleIcon = () => (
  <Icon>
    <path d="M9.500 8.500 12.500 6v12M18.500 5v14" />
  </Icon>
);

export const ConsumeIcon = () => (
  <Icon>
    <path d="M12 4c3.500 4.200 5.500 7 5.500 9.800a5.500 5.500 0 0 1-11 0C6.500 11 8.500 8.200 12 4zM9.500 14h5" />
  </Icon>
);
