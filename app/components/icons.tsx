import React from 'react';

const PATHS = {
    settings: (
        <>
            <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
            <circle cx="15" cy="7" r="2" />
            <circle cx="9" cy="17" r="2" />
        </>
    ),
    shield: <path d="M12 3.5l7 2.5v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6z" />,
    chevronRight: <path d="M9 6l6 6-6 6" />,
    pen: (
        <>
            <path d="M5 19l1-4L16.500 4.500a2 2 0 0 1 3 3L9 18z" />
            <path d="M13 20h7" />
        </>
    ),
    wallet: (
        <>
            <rect x="3.5" y="7" width="17" height="13" rx="2.5" />
            <path d="M3.500 9.500V7a2.500 2.500 0 0 1 2.500-2.500h11V7M20.500 11.500h-4.500a2 2 0 0 0 0 4h4.500" />
        </>
    ),
    refresh: <path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5" />,
    filter: <path d="M4 6h16M7 12h10M10 18h4" />,
    floors: <path d="M5 20.500v-17h14v17zM5 9.200h14M5 14.800h14" />,
};

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
    <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0"
    >
        {PATHS[name]}
    </svg>
);
