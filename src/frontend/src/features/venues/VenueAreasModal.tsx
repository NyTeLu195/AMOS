import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, DataTable, EmptyState, ErrorAlert, Input, Modal, useToast, type Column } from '@/components/ui';
import { venuesApi } from '@/features/prematch/api';
import type { Venue, VenueArea } from '@/features/prematch/types';
import { useVenueMutation } from './hooks';

interface Props {
  /** null = closed. */
  venue: Venue | null;
  onClose: () => void;
}

interface EditState {
  id: string;
  name: string;
  nameEn: string;
  note: string;
}

const sortAreas = (areas: VenueArea[]) => [...areas].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

/** Areas of an existing venue: add, rename / note, activate or deactivate (no delete), reorder. Changes apply immediately. */
export function VenueAreasModal({ venue, onClose }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const [editing, setEditing] = useState<EditState | null>(null);
  const [newName, setNewName] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newNote, setNewNote] = useState('');
  const [addSubmitted, setAddSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const venueId = venue?.id;
  useEffect(() => {
    setEditing(null);
    setNewName('');
    setNewNameEn('');
    setNewNote('');
    setAddSubmitted(false);
    setError(null);
  }, [venueId]);

  const create = useVenueMutation((body: { name: string; nameEn: string | null; note: string | null }) =>
    venuesApi.createArea(venueId!, { name: body.name, nameEn: body.nameEn, note: body.note, order: null, isActive: true }),
  );
  const update = useVenueMutation(
    ({ area, name, nameEn, note, isActive }: { area: VenueArea; name: string; nameEn: string | null; note: string | null; isActive: boolean }) =>
      venuesApi.updateArea(area.id, { name, nameEn, note, order: null, isActive }),
  );
  const reorder = useVenueMutation((ids: string[]) => venuesApi.reorderAreas(venueId!, ids));
  const busy = create.isPending || update.isPending || reorder.isPending;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err);
      return false;
    }
  };

  const areas = sortAreas(venue?.areas ?? []);

  const move = (index: number, delta: -1 | 1) => {
    const ids = areas.map((a) => a.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void run(async () => {
      await reorder.mutateAsync(ids);
      toast.success(t('venues.done.reordered'));
    });
  };

  const saveEdit = (area: VenueArea) => {
    if (!editing || !editing.name.trim()) return;
    const name = editing.name.trim();
    void run(async () => {
      await update.mutateAsync({ area, name, nameEn: editing.nameEn.trim() || null, note: editing.note.trim() || null, isActive: area.isActive });
      toast.success(t('venues.done.areaUpdated', { name }));
      setEditing(null);
    });
  };

  const toggle = (area: VenueArea) =>
    void run(async () => {
      await update.mutateAsync({ area, name: area.name, nameEn: area.nameEn, note: area.note, isActive: !area.isActive });
      toast.success(t(area.isActive ? 'venues.done.areaDeactivated' : 'venues.done.areaActivated', { name: area.name }));
    });

  const add = (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitted(true);
    const name = newName.trim();
    if (!name || busy) return;
    void run(async () => {
      await create.mutateAsync({ name, nameEn: newNameEn.trim() || null, note: newNote.trim() || null });
      toast.success(t('venues.done.areaAdded', { name }));
      setNewName('');
      setNewNameEn('');
      setNewNote('');
      setAddSubmitted(false);
    });
  };

  const columns: Column<VenueArea>[] = [
    { key: 'order', header: t('venues.areas.order'), className: 'nowrap', width: 40, render: (a) => <span className="subtle">{areas.indexOf(a) + 1}</span> },
    {
      key: 'name',
      header: t('venues.fields.areaName'),
      render: (a) =>
        editing?.id === a.id ? (
          <div className="stack-sm">
            <Input
              aria-label={t('venues.fields.areaName')}
              value={editing.name}
              maxLength={100}
              autoFocus
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              error={!editing.name.trim() ? t('validation.required') : undefined}
            />
            <Input
              aria-label={t('venues.fields.areaNameEn')}
              placeholder={t('venues.fields.areaNameEn')}
              value={editing.nameEn}
              maxLength={100}
              onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })}
            />
            <Input
              aria-label={t('venues.fields.areaNote')}
              placeholder={t('venues.fields.areaNote')}
              value={editing.note}
              maxLength={500}
              onChange={(e) => setEditing({ ...editing, note: e.target.value })}
            />
          </div>
        ) : (
          <span>
            {a.name}
            {a.nameEn && <span className="subtle"> · {a.nameEn}</span>}
            {a.note && <span className="table__cell-sub">{a.note}</span>}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('venues.columns.status'),
      className: 'nowrap',
      render: (a) => <Badge tone={a.isActive ? 'success' : 'neutral'}>{a.isActive ? t('venues.status.active') : t('venues.status.inactive')}</Badge>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (a) => {
        const index = areas.indexOf(a);
        if (editing?.id === a.id)
          return (
            <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
              <Button size="sm" variant="primary" icon="check" loading={update.isPending} disabled={!editing.name.trim()} onClick={() => saveEdit(a)}>
                {t('common.save')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          );
        return (
          <div className="row" style={{ justifyContent: 'flex-end', gap: 4, flexWrap: 'nowrap' }}>
            <Button
              size="sm"
              variant="ghost"
              title={t('venues.areas.moveUp')}
              aria-label={t('venues.areas.moveUp')}
              disabled={busy || index === 0}
              onClick={() => move(index, -1)}
            >
              ↑
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title={t('venues.areas.moveDown')}
              aria-label={t('venues.areas.moveDown')}
              disabled={busy || index === areas.length - 1}
              onClick={() => move(index, 1)}
            >
              ↓
            </Button>
            <Button size="sm" variant="ghost" icon="edit" disabled={busy} onClick={() => setEditing({ id: a.id, name: a.name, nameEn: a.nameEn ?? '', note: a.note ?? '' })}>
              {t('common.edit')}
            </Button>
            <Button size="sm" variant={a.isActive ? 'danger-ghost' : 'ghost'} disabled={busy} onClick={() => toggle(a)}>
              {a.isActive ? t('venues.areas.deactivate') : t('venues.areas.activate')}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <Modal
      open={venue !== null}
      title={t('venues.areas.title', { name: venue ? `${venue.code} — ${venue.name}` : '' })}
      onClose={onClose}
      busy={busy}
      size="lg"
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div className="stack">
        <div className="subtle">{t('venues.areas.hint')}</div>
        <ErrorAlert error={error} />
        <DataTable columns={columns} rows={areas} rowKey={(a) => a.id} sortable={false} empty={<EmptyState icon="pin" title={t('venues.areas.empty')} />} />
        <form className="stack-sm" onSubmit={add} noValidate>
          <strong>{t('venues.areas.addTitle')}</strong>
          <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            <div className="grow">
              <Input
                aria-label={t('venues.fields.areaName')}
                placeholder={t('venues.fields.areaName')}
                value={newName}
                maxLength={100}
                onChange={(e) => setNewName(e.target.value)}
                error={addSubmitted && !newName.trim() ? t('validation.required') : undefined}
              />
            </div>
            <div className="grow">
              <Input
                aria-label={t('venues.fields.areaNameEn')}
                placeholder={t('venues.fields.areaNameEn')}
                value={newNameEn}
                maxLength={100}
                onChange={(e) => setNewNameEn(e.target.value)}
              />
            </div>
            <div className="grow">
              <Input
                aria-label={t('venues.fields.areaNote')}
                placeholder={t('venues.fields.areaNote')}
                value={newNote}
                maxLength={500}
                onChange={(e) => setNewNote(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" icon="plus" loading={create.isPending} disabled={busy && !create.isPending}>
              {t('venues.areas.add')}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
