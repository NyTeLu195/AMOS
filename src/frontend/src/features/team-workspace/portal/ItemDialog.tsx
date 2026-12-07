import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { Button, Checkbox, ErrorAlert, Input, Modal, TextArea, useToast } from '@/components/ui';
import { teamPortalApi, usePreMatchMutation } from '@/features/prematch/api';
import { HistoryTimeline, ItemThumb } from '@/features/prematch/components';
import type { ItemDto, ItemRequestBody, VenueRef } from '@/features/prematch/types';
import { useErrorText } from '@/i18n/helpers';

const MAX_IMAGES = 3;
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Create / edit an item request (ADR-055). "Save draft" keeps it for the team only; "Save & send" submits it
 * (photos ≥ 1 and areas ≥ 1 are then required). A rejected item saved without sending goes back to draft.
 */
export function ItemDialog({ matchId, venue, item, onClose }: { matchId: string; venue: VenueRef; item: ItemDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const toast = useToast();
  const errorText = useErrorText();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(item?.name ?? '');
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [note, setNote] = useState(item?.note ?? '');
  const [images, setImages] = useState<string[]>(item?.images ?? []);
  // Inactive areas stay listed only when the item already has them.
  const areas = venue.areas.filter((a) => a.isActive || item?.areas.some((x) => x.id === a.id));
  const [areaIds, setAreaIds] = useState<string[]>(item?.areas.map((a) => a.id) ?? []);
  const [uploading, setUploading] = useState(0);
  const [touched, setTouched] = useState(false);

  const save = usePreMatchMutation((body: ItemRequestBody) => (item ? teamPortalApi.updateItem(item.id, body) : teamPortalApi.createItem(matchId, body)));

  const qty = Number(quantity);
  const errors = {
    name: !name.trim() ? t('prematch.portal.form.nameRequired') : null,
    quantity: !Number.isInteger(qty) || qty < 1 || qty > 999 ? t('errors.ITEM_QUANTITY_INVALID') : null,
    images: images.length === 0 ? t('errors.ITEM_IMAGES_REQUIRED') : null,
    areas: areaIds.length === 0 ? t('errors.ITEM_AREAS_REQUIRED') : null,
  };
  const canDraft = !errors.name && !errors.quantity;
  const canSend = canDraft && !errors.images && !errors.areas;

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_IMAGES - images.length;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > room) toast.error(t('errors.ITEM_TOO_MANY_IMAGES'));
    for (const f of list) {
      if (!f.type.startsWith('image/')) {
        toast.error(t('prematch.portal.form.notImage', { name: f.name }));
        continue;
      }
      if (f.size > MAX_BYTES) {
        toast.error(t('prematch.portal.form.tooLarge', { name: f.name }));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const { path } = await teamPortalApi.uploadImage(f);
        setImages((cur) => (cur.includes(path) || cur.length >= MAX_IMAGES ? cur : [...cur, path]));
      } catch (e) {
        toast.error(errorText(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const send = (submit: boolean) => {
    setTouched(true);
    if (submit ? !canSend : !canDraft) return;
    save.mutate(
      { name: name.trim(), quantity: qty, note: note.trim() || null, images, areaIds, submit },
      {
        onSuccess: () => {
          toast.success(t(submit ? 'prematch.portal.form.sentToast' : 'prematch.portal.form.savedToast'));
          onClose();
        },
      },
    );
  };

  const busy = save.isPending || uploading > 0;
  const rejected = item?.status === 'Rejected';
  const show = (e: string | null) => (touched ? e : null);

  return (
    <Modal
      open
      size="lg"
      busy={save.isPending}
      title={item ? t('prematch.portal.form.editTitle', { name: item.name }) : t('prematch.portal.form.newTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => send(false)} disabled={busy}>
            {t('prematch.portal.form.saveDraft')}
          </Button>
          <Button variant="primary" icon="send" onClick={() => send(true)} disabled={busy} loading={save.isPending}>
            {rejected ? t('prematch.portal.form.saveResubmit') : t('prematch.portal.form.saveSend')}
          </Button>
        </>
      }
    >
      <div className="stack">
        {rejected && item?.reviewNote && <div className="tp-item__review tp-item__review--Rejected">{t('prematch.portal.form.rejectedBecause', { note: item.reviewNote })}</div>}
        <ErrorAlert error={save.error} />
        <div className="tp-form-images">
          <span className="field__label">
            {t('prematch.field.images')} ({images.length}/{MAX_IMAGES})
          </span>
          <div className="pm-thumbs">
            {images.map((p) => (
              <ItemThumb key={p} path={p} size={88} onRemove={() => setImages((cur) => cur.filter((x) => x !== p))} />
            ))}
            {images.length < MAX_IMAGES && (
              <button type="button" className="tp-add-image" onClick={() => fileRef.current?.click()} disabled={uploading > 0}>
                {uploading > 0 ? t('prematch.portal.form.uploading') : `+ ${t('prematch.portal.form.addImage')}`}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
          <span className="subtle">{t('prematch.portal.form.imagesHint')}</span>
          {show(errors.images) && <div className="field__error">{errors.images}</div>}
        </div>
        <div className="form-row">
          <Input label={t('prematch.field.name')} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} error={show(errors.name)} />
          <Input
            label={t('prematch.field.quantity')}
            type="number"
            min={1}
            max={999}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={show(errors.quantity)}
          />
        </div>
        <div>
          <div className="row-between">
            <span className="field__label">{t('prematch.field.areas')}</span>
            <Checkbox
              label={t('prematch.portal.form.allAreas')}
              checked={areas.length > 0 && areas.every((a) => areaIds.includes(a.id))}
              onChange={(e) => setAreaIds(e.target.checked ? areas.filter((a) => a.isActive).map((a) => a.id) : [])}
            />
          </div>
          <div className="tp-area-grid">
            {areas.map((a) => (
              <Checkbox
                key={a.id}
                label={
                  <>
                    {localName(a)}
                    {a.note && <span className="subtle"> · {a.note}</span>}
                  </>
                }
                checked={areaIds.includes(a.id)}
                onChange={(e) => setAreaIds((cur) => (e.target.checked ? [...cur, a.id] : cur.filter((x) => x !== a.id)))}
              />
            ))}
          </div>
          {show(errors.areas) && <div className="field__error">{errors.areas}</div>}
        </div>
        <TextArea label={t('prematch.field.note')} value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} optional />
        {item && item.history.length > 0 && (
          <details>
            <summary>{t('prematch.history.title')}</summary>
            <HistoryTimeline entries={item.history} />
          </details>
        )}
      </div>
    </Modal>
  );
}
