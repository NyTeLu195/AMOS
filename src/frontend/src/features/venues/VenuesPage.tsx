import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, Checkbox, DataTable, EmptyState, PageHeader, useToast, type Column } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useVenues, venuesApi } from '@/features/prematch/api';
import type { Venue, VenueRequest } from '@/features/prematch/types';
import { Permissions } from '@/lib/auth/permissions';
import { useVenueMutation } from './hooks';
import { VenueAreasModal } from './VenueAreasModal';
import { VenueFormModal } from './VenueFormModal';

/**
 * Venue catalog (ADR-055): venues (khu thi đấu) and their areas (khu vực). One level only; seasons, stages, rounds and
 * matches pick a venue from here. Route guarded by Venues.View / Venues.Manage; editing needs Venues.Manage.
 */
export default function VenuesPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.VenuesManage);
  const [includeInactive, setIncludeInactive] = useState(false);
  const query = useVenues(includeInactive);

  const [form, setForm] = useState<{ venue: Venue | null } | null>(null);
  const [areasVenueId, setAreasVenueId] = useState<string | null>(null);
  // Read the venue from the list so the dialog follows refetches after each area change.
  const areasVenue = areasVenueId ? (query.data?.find((v) => v.id === areasVenueId) ?? null) : null;

  const create = useVenueMutation((body: VenueRequest) => venuesApi.create(body));
  const update = useVenueMutation(({ id, body }: { id: string; body: VenueRequest }) => venuesApi.update(id, body));

  const submit = async (body: VenueRequest) => {
    if (form?.venue) {
      const saved = await update.mutateAsync({ id: form.venue.id, body });
      toast.success(t('venues.done.updated', { code: saved.code }));
    } else {
      const saved = await create.mutateAsync(body);
      toast.success(t('venues.done.created', { code: saved.code }));
    }
  };

  const columns: Column<Venue>[] = [
    { key: 'code', header: t('venues.columns.code'), className: 'nowrap', render: (v) => <span className="mono">{v.code}</span> },
    {
      key: 'name',
      header: t('venues.columns.name'),
      render: (v) => (
        <span>
          {v.name}
          {v.nameEn && <span className="subtle"> · {v.nameEn}</span>}
          {(v.address || v.note) && <span className="table__cell-sub">{[v.address, v.note].filter(Boolean).join(' · ')}</span>}
        </span>
      ),
    },
    {
      key: 'areas',
      header: t('venues.columns.areas'),
      sortValue: (v) => v.areas.filter((a) => a.isActive).length,
      render: (v) => {
        const active = [...v.areas].filter((a) => a.isActive).sort((a, b) => a.order - b.order);
        if (v.areas.length === 0) return <span className="subtle">{t('venues.areas.none')}</span>;
        return (
          <span>
            {active.map((a) => (a.nameEn ? `${a.name} (${a.nameEn})` : a.name)).join(', ') || '—'}
            <span className="table__cell-sub">{t('venues.areas.count', { active: active.length, total: v.areas.length })}</span>
          </span>
        );
      },
    },
    {
      key: 'status',
      header: t('venues.columns.status'),
      className: 'nowrap',
      sortValue: (v) => (v.isActive ? t('venues.status.active') : t('venues.status.inactive')),
      render: (v) => (
        <Badge tone={v.isActive ? 'success' : 'neutral'} dot>
          {v.isActive ? t('venues.status.active') : t('venues.status.inactive')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (v) =>
        canManage ? (
          <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
            <Button size="sm" variant="ghost" icon="pin" onClick={() => setAreasVenueId(v.id)}>
              {t('venues.areas.manage')}
            </Button>
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setForm({ venue: v })}>
              {t('common.edit')}
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.venues')}
        subtitle={t('venues.subtitle')}
        actions={
          <>
            <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
              {t('common.refresh')}
            </Button>
            {canManage && (
              <Button variant="primary" icon="plus" onClick={() => setForm({ venue: null })}>
                {t('venues.newVenue')}
              </Button>
            )}
          </>
        }
      />

      <Card flush>
        <div className="toolbar">
          <Checkbox label={t('venues.includeInactive')} checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
        </div>
        <DataTable
          columns={columns}
          rows={query.data}
          rowKey={(v) => v.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={
            <EmptyState
              icon="pin"
              title={t('venues.empty')}
              description={t('venues.emptyHint')}
              action={
                canManage ? (
                  <Button variant="primary" icon="plus" onClick={() => setForm({ venue: null })}>
                    {t('venues.newVenue')}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Card>

      <VenueFormModal open={form !== null} venue={form?.venue ?? null} onClose={() => setForm(null)} onSubmit={submit} />
      <VenueAreasModal venue={areasVenue} onClose={() => setAreasVenueId(null)} />
    </div>
  );
}
