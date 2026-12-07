import { useTranslation } from 'react-i18next';
import { Badge, Icon, type BadgeTone } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { openProtectedFile, useProtectedFileUrl } from '@/lib/api/useProtectedFile';
import { ITEM_IMAGE_PATH } from './api';
import { useLocalName } from './names';
import type { AreaRef, HistoryEntry, ItemStatus, SubmissionWindow, VenueRef } from './types';
import './prematch.css';

export const ITEM_STATUS_TONE: Record<ItemStatus, BadgeTone> = {
  Draft: 'neutral',
  Pending: 'warning',
  Approved: 'success',
  Rejected: 'danger',
  Cancelled: 'neutral',
};

export function ItemStatusBadge({ status, partial }: { status: ItemStatus; partial?: boolean }) {
  const { t } = useTranslation();
  return (
    <Badge tone={ITEM_STATUS_TONE[status] ?? 'neutral'}>
      {partial && status === 'Approved' ? t('prematch.status.PartiallyApproved') : t(`prematch.status.${status}`)}
    </Badge>
  );
}

/** "Open until 18:00 10/12" / "Closed at …" / "Closed (match prepared)" / "Not used". */
export function WindowBadge({ window, label }: { window: SubmissionWindow; label?: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  let tone: BadgeTone = 'neutral';
  let text: string;
  if (!window.enabled) text = t('prematch.window.disabled');
  else if (window.open) {
    tone = 'success';
    text = window.deadline ? t('prematch.window.openUntil', { deadline: fmt.dateTime(window.deadline) }) : t('prematch.window.open');
  } else if (window.closed === 'deadline') {
    tone = 'danger';
    text = t('prematch.window.closedAt', { deadline: fmt.dateTime(window.deadline) });
  } else {
    tone = 'warning';
    text = t('prematch.window.closedMatch');
  }
  return (
    <Badge tone={tone}>
      {label ? `${label}: ` : ''}
      {text}
    </Badge>
  );
}

/** Requested areas; with `approvedAreaIds`, areas left out of the approval are struck through. */
export function AreaChips({ areas, approvedAreaIds }: { areas: AreaRef[]; approvedAreaIds?: string[] | null }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  if (areas.length === 0) return <span className="muted">{t('prematch.noAreas')}</span>;
  return (
    <span className="pm-areas">
      {areas.map((a) => {
        const refused = !!approvedAreaIds && !approvedAreaIds.includes(a.id);
        return (
          <span key={a.id} className={`pm-area${refused ? ' pm-area--refused' : ''}${!a.isActive ? ' pm-area--inactive' : ''}`} title={a.note ?? undefined}>
            {localName(a)}
          </span>
        );
      })}
    </span>
  );
}

/** Item photo (bearer-protected); click opens it full size. */
export function ItemThumb({ path, size = 64, onRemove }: { path: string; size?: number; onRemove?: () => void }) {
  const { t } = useTranslation();
  const { url, error } = useProtectedFileUrl(ITEM_IMAGE_PATH, { path });
  return (
    <span className="pm-thumb" style={{ width: size, height: size }}>
      {url ? (
        <button type="button" className="pm-thumb__open" onClick={() => void openProtectedFile(ITEM_IMAGE_PATH, { path })} aria-label={t('prematch.openImage')}>
          <img src={url} alt="" />
        </button>
      ) : (
        <Icon name={error ? 'alert' : 'image'} size={18} aria-hidden="true" />
      )}
      {onRemove && (
        <button type="button" className="pm-thumb__remove" onClick={onRemove} aria-label={t('prematch.removeImage')}>
          <Icon name="x" size={12} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

export function ItemThumbs({ images, size }: { images: string[]; size?: number }) {
  if (images.length === 0) return null;
  return (
    <span className="pm-thumbs">
      {images.map((p) => (
        <ItemThumb key={p} path={p} size={size} />
      ))}
    </span>
  );
}

export function VenueLine({ venue }: { venue: VenueRef | null }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  return (
    <span className="pm-venue">
      <Icon name="pin" size={14} aria-hidden="true" />
      {venue ? localName(venue) : <span className="muted">{t('prematch.noVenue')}</span>}
    </span>
  );
}

/** Who did what and when; edits list each field old → new. */
export function HistoryTimeline({ entries, empty }: { entries: HistoryEntry[]; empty?: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  if (entries.length === 0) return <p className="muted">{empty ?? t('prematch.history.empty')}</p>;
  const field = (f: string) => t(`prematch.field.${f}`, { defaultValue: t(`matches.position.${f}`, { defaultValue: f }) });
  return (
    <ol className="pm-history">
      {entries.map((h, i) => (
        <li key={i} className={`pm-history__item pm-history__item--${h.action}`}>
          <div className="pm-history__head">
            <strong>{t(`prematch.action.${h.action}`, { defaultValue: h.action })}</strong>
            <span className="muted">
              {h.actorName}
              {h.actorRole ? ` · ${t(`roles.${h.actorRole}`, { defaultValue: h.actorRole })}` : ''} · {fmt.dateTime(h.at)}
            </span>
          </div>
          {h.changes && h.changes.length > 0 && (
            <ul className="pm-history__changes">
              {h.changes.map((c, k) => (
                <li key={k}>
                  {field(c.field)}: <span className="pm-old">{c.old ?? '—'}</span> → <span className="pm-new">{c.new ?? '—'}</span>
                </li>
              ))}
            </ul>
          )}
          {h.reason && <div className="pm-history__reason">{t('prematch.history.reason', { reason: h.reason })}</div>}
        </li>
      ))}
    </ol>
  );
}
