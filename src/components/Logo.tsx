interface LogoProps {
  size?: number;
  className?: string;
}

export function Logo({ size = 32, className = '' }: LogoProps) {
  return (
    <span
      className={`inline-flex items-center font-extrabold tracking-tight ${className}`}
      style={{ fontSize: size, lineHeight: 1 }}
    >
      <span className="text-neutral-900">Ar</span>
      <span className="text-emerald-500">h</span>
      <span className="text-neutral-900">io</span>
    </span>
  );
}
