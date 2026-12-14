import React from "react";

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  borderRadius?: number | string;
  circle?: boolean;
  count?: number;
  className?: string;
}

export function Skeleton({
  width,
  height = 16,
  borderRadius = 4,
  circle = false,
  count = 1,
  className = "",
}: SkeletonProps) {
  const style: React.CSSProperties = {
    width: width ?? "100%",
    height,
    borderRadius: circle ? "9999px" : borderRadius,
  };

  if (count <= 1) {
    return (
      <span
        aria-hidden="true"
        style={style}
        className={`inline-block animate-pulse bg-cu-hover align-middle ${className}`.trim()}
      />
    );
  }

  return (
    <span aria-hidden="true" className="inline-flex flex-col gap-1.5">
      {Array.from({ length: count }).map((_, idx) => (
        <span
          key={idx}
          style={style}
          className={`inline-block animate-pulse bg-cu-hover align-middle ${className}`.trim()}
        />
      ))}
    </span>
  );
}

export default Skeleton;
