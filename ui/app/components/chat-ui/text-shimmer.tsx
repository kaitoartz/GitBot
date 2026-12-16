"use client";

import { type ComponentProps } from "react";

export type TextShimmerProps = ComponentProps<"span"> & {
  active?: boolean;
};

export default function TextShimmer({
  active = true,
  className,
  children,
  style,
  ...props
}: TextShimmerProps) {
  return (
    <span
      data-slot="text-shimmer"
      data-active={active ? "true" : "false"}
      className={className}
      style={style}
      {...props}
    >
      {children}
    </span>
  );
}
