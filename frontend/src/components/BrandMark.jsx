/**
 * TenantOS logo mark: three stacked layers inside a rounded tile.
 * It inherits the current text colour, so it works in both themes.
 */
export default function BrandMark({ size = 32, className = '' }) {
  return (
    <span
      className={`brand-mark${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" width={size} height={size} fill="none">
        <path
          d="M16 7.2L25 11.6 16 16 7 11.6 16 7.2z"
          fill="currentColor"
        />
        <path
          d="M7.6 16.4L16 20.6l8.4-4.2"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.62"
        />
        <path
          d="M7.6 21.2L16 25.4l8.4-4.2"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.32"
        />
      </svg>
    </span>
  );
}
