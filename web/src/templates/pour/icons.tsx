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
