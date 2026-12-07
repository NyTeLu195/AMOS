import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { AreaChips, HistoryTimeline, ItemStatusBadge, ItemThumbs } from '@/features/prematch/components';
import type { ItemDto } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';
import { isPartial } from './logic';

/** One item: photos, name, quantity, note, areas (refused ones struck through), status, review and history. */
export function ItemRow({
  item,
  canAct,
  onApprove,
  onReject,
  onUnapprove,
}: {
  item: ItemDto;
  canAct: boolean;
  onApprove: () => void;
  onReject: () => void;
  onUnapprove: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [historyOpen, setHistoryOpen] = useState(false);
  const partial = isPartial(item);
  // The last review action (history is newest first) gives the wording of the reviewer line.
  const lastReview = item.history.find((h) => ['Approved', 'PartiallyApproved', 'Rejected', 'Unapproved'].includes(h.action));

  return (
    <li className={`ir-item ir-item--${item.status}`}>
      <div className="ir-item__photos">
        <ItemThumbs images={item.images} size={64} />
      </div>
      <div className="ir-item__main">
        <div className="ir-item__title">
          <strong>{item.name}</strong>
          <span className="ir-item__qty">{t('itemReview.item.quantity', { count: item.quantity })}</span>
          <ItemStatusBadge status={item.status} partial={partial} />
        </div>
        {item.note && <div className="ir-item__note">{item.note}</div>}
        <AreaChips areas={item.areas} approvedAreaIds={item.status === 'Approved' ? item.approvedAreaIds : null} />
        <div className="ir-item__meta subtle">
          {item.submittedAt && <span>{t('itemReview.item.submitted', { time: fmt.dateTime(item.submittedAt), name: item.createdByName })}</span>}
          {item.copiedFromItemId && <span>{t('itemReview.item.copied')}</span>}
        </div>
        {item.reviewedByName && item.reviewedAt && (
          <div className="ir-item__review">
            <span className="muted">
              {t('itemReview.item.reviewed', {
                action: lastReview ? t(`prematch.action.${lastReview.action}`) : t(`prematch.status.${item.status}`),
                name: item.reviewedByName,
                time: fmt.dateTime(item.reviewedAt),
              })}
            </span>
            {item.reviewNote && <div>{t('itemReview.item.reviewNote', { note: item.reviewNote })}</div>}
          </div>
        )}
        {item.history.length > 0 && (
          <div>
            <Button variant="ghost" size="sm" icon={historyOpen ? 'chevronDown' : 'chevronRight'} onClick={() => setHistoryOpen((v) => !v)} aria-expanded={historyOpen}>
              {historyOpen ? t('itemReview.item.hideHistory') : t('itemReview.item.history', { count: item.history.length })}
            </Button>
            {historyOpen && (
              <div className="ir-item__history">
                <HistoryTimeline entries={item.history} />
              </div>
            )}
          </div>
        )}
      </div>
      {canAct && (item.status === 'Pending' || item.status === 'Approved') && (
        <div className="ir-item__actions">
          {item.status === 'Pending' && (
            <>
              <Button size="sm" variant="primary" icon="check" onClick={onApprove}>
                {t('itemReview.action.approve')}
              </Button>
              <Button size="sm" variant="danger-ghost" icon="x" onClick={onReject}>
                {t('itemReview.action.reject')}
              </Button>
            </>
          )}
          {item.status === 'Approved' && (
            <Button size="sm" variant="danger-ghost" icon="ban" onClick={onUnapprove}>
              {t('itemReview.action.unapprove')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
