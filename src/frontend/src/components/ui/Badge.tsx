import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

export function Badge({ tone = 'neutral', dot, children, title }: { tone?: BadgeTone; dot?: boolean; children: ReactNode; title?: string }) {
  return (
    <span className={`badge${tone !== 'neutral' ? ` badge--${tone}` : ''}`} title={title}>
      {dot && <span className="badge__dot" />}
      {children}
    </span>
  );
}

export function BadgeList({ children }: { children: ReactNode }) {
  return <span className="badge-list">{children}</span>;
}
