interface AxiomLogoProps {
  size?: number;
  variant?: 'badge' | 'mark';
  className?: string;
}

export function AxiomLogo({
  size = 28,
  variant = 'badge',
  className = '',
}: AxiomLogoProps) {
  if (variant === 'mark') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M16 3.5L27.5 26.5H22.2L16 13.6L9.8 26.5H4.5L16 3.5Z"
          fill="currentColor"
        />
        <path
          d="M11.7 21.5L16 18.8L20.3 21.5L16 26.5L11.7 21.5Z"
          fill="#2563EB"
        />
      </svg>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={`inline-flex items-center justify-center rounded-xl bg-slate-950 dark:bg-white text-white dark:text-slate-950 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M16 3.5L27.5 26.5H22.2L16 13.6L9.8 26.5H4.5L16 3.5Z"
          fill="currentColor"
        />
        <path
          d="M11.6 21.6L16 18.6L20.4 21.6L16 26.5L11.6 21.6Z"
          fill="#3B82F6"
        />
      </svg>
    </div>
  );
}
