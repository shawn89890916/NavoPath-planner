import { createElement, type SVGProps } from "react";
import type { SanitizedSvgPrimitive } from "./svgSanitize";

const ATTR_MAP: Record<string, string> = {
  "stroke-width": "strokeWidth",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
};

function toReactSvgAttrs(attrs: Record<string, string>): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    mapped[ATTR_MAP[key] ?? key] = value;
  }
  return mapped;
}

export interface NavoSvgIconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  iconId: string;
  size?: number | string;
  strokeWidth?: number | string;
  path?: string;
  primitives?: readonly SanitizedSvgPrimitive[];
}

export function NavoSvgIcon({
  iconId,
  size = 16,
  strokeWidth,
  path,
  primitives,
  className,
  style,
  ...props
}: NavoSvgIconProps) {
  const mergedStyle = strokeWidth === undefined
    ? (style ? { strokeWidth: "var(--np-icon-stroke-width, 1.8)", ...style } : { strokeWidth: "var(--np-icon-stroke-width, 1.8)" })
    : style;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `np-icon ${className}` : "np-icon"}
      style={mergedStyle}
      aria-hidden={props["aria-label"] ? undefined : true}
      data-navo-icon={iconId}
      {...props}
    >
      {primitives
        ? primitives.map((primitive, index) =>
            createElement(primitive.tag, { key: index, ...toReactSvgAttrs(primitive.attrs) }),
          )
        : path
          ? <path d={path} />
          : null}
    </svg>
  );
}
