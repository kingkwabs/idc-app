import type { ReactNode } from "react";
import { cn } from "./ui/utils";

type Artwork = "city" | "ship" | "documents" | "rotor" | "fan";

export function HubHero({
  title,
  eyebrow,
  artwork,
  actions,
  className,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  artwork?: Artwork;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("hub-hero", artwork && "with-art", className)}>
      <div className="hub-heading">
        {eyebrow && <div className="hub-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
      </div>
      {artwork && <img src={`/hub/${artwork}.svg`} className={`hub-art hub-art-${artwork}`} alt="" />}
      {actions && <div className="hub-actions">{actions}</div>}
    </div>
  );
}

export function HubSurface({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("hub-surface", className)}>{children}</div>;
}

export function HubBrand() {
  return (
    <span className="hub-brand">
      <svg viewBox="0 0 48 44" aria-hidden="true" fill="currentColor">
        <path d="M2 0h39L2 2.5zm0 5h28L2 7.5zm0 5h18L2 12.5zm1 16h7v16H3z" />
        <circle cx="6.5" cy="20" r="3.8" fill="var(--hub-amber)" />
        <path fillRule="evenodd" d="M23 17h7v25H20a9.5 9.5 0 1 1 0-19h3zm0 12h-2a3.5 3.5 0 1 0 0 7h2z" />
        <path d="M46 24v6c-3-1-8-2-8 2.5s5 3.5 8 2.5v6c-7 3-15 0-15-8.5s8-11 15-8.5" />
      </svg>
      <span className="sr-only">IDC </span>Energy
    </span>
  );
}
