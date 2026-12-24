import type { ReactNode } from 'react'

const PATHS = {
  play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" />,
  restart: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />,
  search: <path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" />,
  back: <path d="M14 5l-7 7 7 7" />,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" />,
  code: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />,
  copy: <path d="M9 9h11v11H9zM5 15H4V4h11v1" />,
  error: <path d="M12 3l9.5 17h-19zM12 9.5v5M12 17.2v.1" />,
  console: <path d="M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15H16" />,
  request: <path d="M7 20V5M3.5 8.5 7 5l3.5 3.5M17 4v15M13.5 15.5 17 19l3.5-3.5" />,
  rage: <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11l5 1.5c1 .3 1.6 1.2 1.4 2.200l-.9 5.300H10l-4.500-6 1.500-1zM4 5l1.500 1M10.500 1v1.500M17 5l-1.500 1" />,
  dead: <path d="M9 11V5.500a1.500 1.500 0 0 1 3 0V11l5 1.500c1 .3 1.600 1.200 1.400 2.200l-.9 5.300H10l-4.500-6 1.500-1zM15.500 3l4 4M19.500 3l-4 4" />,
  navigate: <path d="M4 12h15M13.500 6.500 19 12l-5.500 5.500" />,
  click: <path d="M6 3.500v14l4-3.800 2.600 5.700 2.600-1.200-2.600-5.500h5.600z" />,
  fill: <path d="M9 5h3m0 0h3m-3 0v14m-3 0h6M4 9v6M20 9v6" />,
  check: <path d="M4 4h16v16H4zM8 12l3 3 5-6" />,
  select: <path d="M4 6h16v12H4zM9 11l3 3 3-3" />,
  press: <path d="M4 7h16v11H4zM8 14.500h8M8 10.500h.1M12 10.500h.1M16 10.500h.1" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}
