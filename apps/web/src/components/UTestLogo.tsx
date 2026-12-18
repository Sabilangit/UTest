export function UTestLogo({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none text-ios-ink">
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect x="1.5" y="1.5" width="17" height="17" rx="4.5" stroke="currentColor" strokeWidth="2" />
        <path
          d="M6.5 6.5V10.5C6.5 12.433 8.067 14 10 14C11.933 14 13.5 12.433 13.5 10.5V6.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-semibold tracking-tight text-ios-ink">UTest</span>
    </span>
  );
}
