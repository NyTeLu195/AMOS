import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { Alert, Button, Checkbox, ErrorAlert, FieldShell, Modal, TextArea, useToast } from '@/components/ui';
import { itemReviewApi, usePreMatchMutation } from '@/features/prematch/api';
import { ItemThumbs } from '@/features/prematch/components';
import type { ItemDto } from '@/features/prematch/types';

/**
 * Approve an item for all (default) or some of the requested areas. Fewer areas than requested = partly approved,
 * which needs a reason the team sees.
 */
export function ApproveDialog({ item, onClose }: { item: ItemDto; onClose: () => void }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const toast = useToast();
  const [checked, setChecked] = useState<string[]>(() => item.areas.map((a) => a.id));
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const approve = usePreMatchMutation((a: { id: string; areaIds: string[] | null; reason: string | null }) =>
    itemReviewApi.approve(a.id, a.areaIds, a.reason),
  );

  const all = item.areas.every((a) => checked.includes(a.id));
  const partial = !all;
  const noArea = item.areas.length > 0 && checked.length === 0;
  const reasonMissing = partial && reason.trim().length === 0;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (noArea || reasonMissing || approve.isPending) return;
    try {
      await approve.mutateAsync({
        id: item.id,
        // Keep the requested order; null = every requested area.
        areaIds: all ? null : item.areas.filter((a) => checked.includes(a.id)).map((a) => a.id),
        reason: reason.trim() || null,
      });
      toast.success(partial ? t('itemReview.toast.partiallyApproved', { name: item.name }) : t('itemReview.toast.approved', { name: item.name }));
      onClose();
    } catch {
      // Shown inline by <ErrorAlert>.
    }
  };

  return (
    <Modal
      open
      title={t('itemReview.approve.title', { name: item.name })}
      onClose={onClose}
      busy={approve.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={approve.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon="check" loading={approve.isPending} onClick={() => void submit()}>
            {t('itemReview.action.approve')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="row">
          <ItemThumbs images={item.images.slice(0, 1)} size={48} />
          <div>
            <strong>{item.name}</strong> · {t('itemReview.item.quantity', { count: item.quantity })}
            {item.note && <div className="muted">{item.note}</div>}
          </div>
        </div>
        <FieldShell
          id={`approve-areas-${item.id}`}
          label={t('itemReview.approve.areas')}
          hint={t('itemReview.approve.areasHint')}
          error={touched && noArea ? t('itemReview.approve.noArea') : undefined}
        >
          <div className="check-group" id={`approve-areas-${item.id}`} role="group">
            {item.areas.map((a) => (
              <Checkbox
                key={a.id}
                label={localName(a)}
                checked={checked.includes(a.id)}
                disabled={approve.isPending}
                onChange={(e) => setChecked((list) => (e.target.checked ? [...list, a.id] : list.filter((x) => x !== a.id)))}
              />
            ))}
          </div>
        </FieldShell>
        {partial && !noArea && <Alert tone="warning">{t('itemReview.approve.partial')}</Alert>}
        <TextArea
          label={partial ? t('itemReview.approve.reason') : t('itemReview.approve.note')}
          optional={!partial}
          value={reason}
          maxLength={1000}
          rows={3}
          onChange={(e) => setReason(e.target.value)}
          error={touched && reasonMissing && !noArea ? t('itemReview.approve.reasonRequired') : undefined}
          required={partial}
        />
        <ErrorAlert error={approve.error} />
      </form>
    </Modal>
  );
}
