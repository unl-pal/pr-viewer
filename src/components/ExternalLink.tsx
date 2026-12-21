import type { AnchorHTMLAttributes, ReactNode } from "react";

type ExternalLinkProps = Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "rel" | "target"
> & {
  children: ReactNode;
  href: string;
};

export default function ExternalLink({
  children,
  ...linkProps
}: ExternalLinkProps) {
  return (
    <a {...linkProps} target="_blank" rel="noopener noreferrer">
      {children}
      <span aria-hidden="true" className="external-link-icon">
        ↗
      </span>
      <span className="visually-hidden"> opens in a new tab</span>
    </a>
  );
}
