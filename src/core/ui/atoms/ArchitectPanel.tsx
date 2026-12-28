import type { HTMLAttributes, ReactNode } from "react";

export type ArchitectPanelRail = "left" | "top" | "none";
export type ArchitectPanelElement = "section" | "article" | "div";

export interface ArchitectPanelProps extends HTMLAttributes<HTMLElement> {
  rail?: ArchitectPanelRail;
  as?: ArchitectPanelElement;
  children: ReactNode;
}

const RAIL_CLASS_MAP: Record<ArchitectPanelRail, string> = {
  left: "architect-rail-left",
  top: "architect-rail-top",
  none: "",
};

export function ArchitectPanel({
  rail = "none",
  as = "section",
  className = "",
  children,
  ...rest
}: ArchitectPanelProps) {
  const Component = as;
  const railClass = RAIL_CLASS_MAP[rail];
  const mergedClassName = ["architect-panel", railClass, className]
    .filter(Boolean)
    .join(" ");

  return (
    <Component className={mergedClassName} {...rest}>
      {children}
    </Component>
  );
}
