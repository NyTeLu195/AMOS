import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, Select, useToast } from '@/components/ui';
import { teamPortalApi, usePreMatchMutation } from '@/features/prematch/api';
import { AreaChips, HistoryTimeline, ItemStatusBadge, ItemThumbs, WindowBadge } from '@/features/prematch/components';
import { ITEM_STATUSES, type ItemDto, type TeamPortalMatch } from '@/features/prematch/types';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { CopyDialog } from './CopyDialog';
import { ItemDialog } from './ItemDialog';

const editable = (i: ItemDto) => i.status === 'Draft' || i.status === 'Rejected';

/**
 * Item requests of the team for one match (ADR-055): drafts, bulk "send for review", edit / resubmit after a
 * rejection, cancel, copy from a previous match. After the deadline everything is locked except cancelling.
 */
export function ItemsTab({ data }: { data: TeamPortalMatch }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const fmt = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const m = data.match;
  const open = m.itemWindow.open;
  const venue = m.venue;
  const [area, setArea] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<ItemDto | 'new' | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [cancelling, setCancelling] = useState<ItemDto | null>(null);
  const [deleting, setDeleting] = useState<ItemDto | null>(null);
  const [historyOpen, setHistoryOpen] = useState<Set<string>>(new Set());

  const items = useMemo(
    () => data.items.filter((i) => (!area || i.areas.some((a) => a.id === area)) && (!status || i.status === status)),
    [data.items, area, status],
  );
  const selectable = open ? data.items.filter(editable) : [];
  const chosen = selectable.filter((i) => selected.has(i.id));

  const submit = usePreMatchMutation((ids: string[]) => teamPortalApi.submitItems(m.id, ids));
  const cancel = usePreMatchMutation((args: { id: string; reason: string | null }) => teamPortalApi.cancelItem(args.id, args.reason));
  const remove = usePreMatchMutation((id: string) => teamPortalApi.deleteDraft(id));

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const onSubmitSelected = () =>
    submit.mutate(
      chosen.map((i) => i.id),
      {
        onSuccess: () => {
          toast.success(t('prematch.portal.itemsSubmittedToast', { count: chosen.length }));
          setSelected(new Set());
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );

  const counts = ITEM_STATUSES.map((s) => [s, data.items.filter((i) => i.status === s).length] as const).filter(([, n]) => n > 0);

  return (
    <div className="tp-tab stack">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <WindowBadge window={m.itemWindow} label={t('prematch.portal.deadline')} />
        {counts.map(([s, n]) => (
          <span key={s} className="row" style={{ gap: 4 }}>
            <ItemStatusBadge status={s} /> {n}
          </span>
        ))}
      </div>

      {!venue && <Alert tone="warning">{t('errors.MATCH_VENUE_NOT_SET')}</Alert>}
      {open && venue && <Alert tone="info">{t('prematch.portal.itemsHint')}</Alert>}
      {!open && m.itemWindow.enabled && <Alert tone="warning">{t('prematch.portal.itemsLocked')}</Alert>}

      <div className="tp-toolbar">
        {open && venue && (
          <>
            <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
              {t('prematch.portal.addItem')}
            </Button>
            <Button icon="copy" onClick={() => setCopyOpen(true)}>
              {t('prematch.portal.copyFromPrevious')}
            </Button>
            <Button icon="send" disabled={chosen.length === 0} loading={submit.isPending} onClick={onSubmitSelected}>
              {t('prematch.portal.submitSelected', { count: chosen.length })}
            </Button>
          </>
        )}
        <span className="grow" />
        {venue && venue.areas.length > 0 && (
          <Select
            aria-label={t('prematch.field.areas')}
            value={area}
            onChange={(e) => setArea(e.target.value)}
            options={[{ value: '', label: t('prematch.portal.allAreas') }, ...venue.areas.map((a) => ({ value: a.id, label: localName(a) }))]}
          />
        )}
        <Select
          aria-label={t('prematch.portal.status')}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[{ value: '', label: t('prematch.portal.allStatuses') }, ...ITEM_STATUSES.map((s) => ({ value: s, label: t(`prematch.status.${s}`) }))]}
        />
      </div>

      {selectable.length > 1 && (
        <Checkbox
          label={t('prematch.portal.selectAllEditable', { count: selectable.length })}
          checked={chosen.length === selectable.length}
          onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((i) => i.id)) : new Set())}
        />
      )}

      {items.length === 0 ? (
        <EmptyState icon="package" title={t(data.items.length === 0 ? 'prematch.portal.noItems' : 'prematch.portal.noItemsFiltered')} />
      ) : (
        <ul className="tp-items">
          {items.map((i) => {
            const partial = i.status === 'Approved' && !!i.approvedAreaIds && i.approvedAreaIds.length < i.areas.length;
            return (
              <li key={i.id} className={`tp-item tp-item--${i.status}`}>
                <div className="tp-item__select">
                  {open && editable(i) && (
                    <Checkbox
                      label={<span className="sr-only">{t('prematch.portal.select')}</span>}
                      checked={selected.has(i.id)}
                      onChange={() => setSelected((s) => toggle(s, i.id))}
                    />
                  )}
                </div>
                <ItemThumbs images={i.images} size={64} />
                <div className="tp-item__body">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <strong>{i.name}</strong>
                    <span className="muted">× {i.quantity}</span>
                    <ItemStatusBadge status={i.status} partial={partial} />
                  </div>
                  <AreaChips areas={i.areas} approvedAreaIds={i.status === 'Approved' ? i.approvedAreaIds : null} />
                  {i.note && <div className="tp-item__note">{i.note}</div>}
                  {i.reviewNote && (i.status === 'Rejected' || i.status === 'Approved' || i.status === 'Pending') && (
                    <div className={`tp-item__review tp-item__review--${i.status}`}>
                      {t('prematch.portal.reviewNote', { by: i.reviewedByName ?? '', at: fmt.dateTime(i.reviewedAt), note: i.reviewNote })}
                    </div>
                  )}
                  <button type="button" className="link-button" onClick={() => setHistoryOpen((s) => toggle(s, i.id))}>
                    {t('prematch.history.title')} ({i.history.length}) {historyOpen.has(i.id) ? '▴' : '▾'}
                  </button>
                  {historyOpen.has(i.id) && <HistoryTimeline entries={i.history} />}
                </div>
                <div className="tp-item__actions">
                  {open && editable(i) && (
                    <Button size="sm" icon="edit" onClick={() => setEditing(i)}>
                      {i.status === 'Rejected' ? t('prematch.portal.editResubmit') : t('common.edit')}
                    </Button>
                  )}
                  {open && i.status === 'Draft' && (
                    <Button size="sm" variant="ghost" icon="trash" onClick={() => setDeleting(i)}>
                      {t('prematch.portal.deleteDraft')}
                    </Button>
                  )}
                  {(i.status === 'Pending' || i.status === 'Rejected') && (
                    <Button size="sm" variant="ghost" icon="ban" onClick={() => setCancelling(i)}>
                      {t('prematch.portal.cancelItem')}
                    </Button>
                  )}
                  {i.copiedFromItemId && <Badge tone="info">{t('prematch.portal.copied')}</Badge>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && venue && (
        <ItemDialog matchId={m.id} venue={venue} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {copyOpen && <CopyDialog matchId={m.id} onClose={() => setCopyOpen(false)} />}
      <ConfirmDialog
        open={!!cancelling}
        title={t('prematch.portal.cancelTitle', { name: cancelling?.name ?? '' })}
        message={t('prematch.portal.cancelMessage')}
        confirmLabel={t('prematch.portal.cancelItem')}
        requireReason={false}
        onConfirm={(reason) => cancel.mutateAsync({ id: cancelling!.id, reason: reason.trim() || null }).then(() => toast.success(t('prematch.portal.cancelledToast')))}
        onClose={() => setCancelling(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        title={t('prematch.portal.deleteTitle', { name: deleting?.name ?? '' })}
        confirmLabel={t('prematch.portal.deleteDraft')}
        requireReason={false}
        irreversible
        onConfirm={() => remove.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
