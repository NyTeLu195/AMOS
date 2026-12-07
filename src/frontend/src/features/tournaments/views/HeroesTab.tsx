import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, Select, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { asUtc } from '@/features/teams/components/shared';
import { useFormat } from '@/i18n/helpers';
import { apiBase } from '@/lib/api/config';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useHeroCatalog, useHeroLookup, useTournamentHeroes } from '../api';
import type { TournamentHeroDto } from '../types';

type Filter = '' | 'enabled' | 'disabled';

/** Per-tournament hero availability (§14): disabling a hero here never affects other tournaments. */
export function HeroesTab({ tournamentId }: { tournamentId: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.HeroesManageAvailability);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingChange, setPendingChange] = useState<{ ids: string[]; enabled: boolean } | null>(null);

  const query = useTournamentHeroes(tournamentId);
  const catalog = useHeroCatalog(hasPermission(Permissions.HeroesView));
  const lookup = useHeroLookup(catalog.data);
  const mutate = useInvalidatingMutation(
    ({ ids, enabled, reason }: { ids: string[]; enabled: boolean; reason: string }) => tournamentsApi.setHeroes(tournamentId, ids, enabled, reason),
    [tournamentKeys.heroes(tournamentId), ['tournaments', 'effective']],
  );

  const name = (h: TournamentHeroDto) => lookup.get(h.heroId)?.name ?? h.defaultName;
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return query.data
      ?.filter((h) => (filter === '' ? true : filter === 'enabled' ? h.isEnabled : !h.isEnabled))
      .filter((h) => !s || name(h).toLowerCase().includes(s) || h.code.toLowerCase().includes(s) || h.defaultName.toLowerCase().includes(s))
      .sort((a, b) => name(a).localeCompare(name(b)));
  }, [query.data, search, filter, lookup]);

  const disabledCount = query.data?.filter((h) => !h.isEnabled).length ?? 0;
  const toggleSel = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allShownSelected = !!rows?.length && rows.every((h) => selected.has(h.heroId));

  const columns: Column<TournamentHeroDto>[] = [
    ...(canManage
      ? [
          {
            key: 'sel',
            width: 36,
            sortable: false,
            header: (
              <input
                type="checkbox"
                aria-label={t('tournaments.heroes.selectAll')}
                checked={allShownSelected}
                onChange={() => setSelected(allShownSelected ? new Set() : new Set(rows?.map((h) => h.heroId)))}
              />
            ),
            render: (h: TournamentHeroDto) => (
              <input type="checkbox" aria-label={name(h)} checked={selected.has(h.heroId)} onChange={() => toggleSel(h.heroId)} />
            ),
          },
        ]
      : []),
    {
      key: 'hero',
      header: t('tournaments.heroes.hero'),
      sortValue: (h) => name(h),
      render: (h) => {
        const avatar = lookup.get(h.heroId)?.avatarUrl;
        return (
          <div className="entity-cell">
            {avatar ? <img className="entity-image entity-image--round" src={`${apiBase}${avatar}`} alt="" width={28} height={28} loading="lazy" /> : null}
            <div>
              <span className="strong">{name(h)}</span>
              <div className="table__cell-sub mono">{h.code}</div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'global',
      header: t('tournaments.heroes.globalStatus'),
      sortValue: (h) => (h.isActive ? t('tournaments.heroes.active') : t('tournaments.heroes.inactive')),
      render: (h) => (h.isActive ? <Badge tone="success">{t('tournaments.heroes.active')}</Badge> : <Badge tone="neutral">{t('tournaments.heroes.inactive')}</Badge>),
    },
    {
      key: 'enabled',
      header: t('tournaments.heroes.inTournament'),
      sortValue: (h) => (h.isEnabled ? t('tournaments.heroes.enabled') : t('tournaments.heroes.disabled')),
      render: (h) =>
        h.isEnabled ? (
          <Badge tone="success" dot>
            {t('tournaments.heroes.enabled')}
          </Badge>
        ) : (
          <>
            <Badge tone="danger" dot>
              {t('tournaments.heroes.disabled')}
            </Badge>
            {h.disabledReason && <div className="table__cell-sub">{h.disabledReason}</div>}
            {h.disabledAt && <div className="table__cell-sub">{fmt.dateTime(asUtc(h.disabledAt))}</div>}
          </>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (h) =>
        canManage && (
          <Button
            size="sm"
            variant={h.isEnabled ? 'danger-ghost' : 'ghost'}
            icon={h.isEnabled ? 'ban' : 'check'}
            onClick={() => setPendingChange({ ids: [h.heroId], enabled: !h.isEnabled })}
          >
            {h.isEnabled ? t('tournaments.heroes.disable') : t('tournaments.heroes.enable')}
          </Button>
        ),
    },
  ];

  const sel = Array.from(selected);
  return (
    <Card flush title={t('tournaments.detail.tabs.heroes')} subtitle={t('tournaments.heroes.subtitle', { disabled: disabledCount, total: query.data?.length ?? 0 })}>
      <div className="toolbar">
        <div className="toolbar__search">
          <Input type="search" label={t('common.search')} placeholder={t('tournaments.heroes.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select
          label={t('fields.status')}
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          options={[
            { value: '', label: t('common.all') },
            { value: 'enabled', label: t('tournaments.heroes.enabled') },
            { value: 'disabled', label: t('tournaments.heroes.disabled') },
          ]}
        />
        <div className="grow" />
        {canManage && sel.length > 0 && (
          <>
            <span className="subtle">{t('tournaments.heroes.selectedCount', { count: sel.length })}</span>
            <Button size="sm" icon="check" onClick={() => setPendingChange({ ids: sel, enabled: true })}>
              {t('tournaments.heroes.enableSelected')}
            </Button>
            <Button size="sm" variant="danger" icon="ban" onClick={() => setPendingChange({ ids: sel, enabled: false })}>
              {t('tournaments.heroes.disableSelected')}
            </Button>
          </>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(h) => h.heroId}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={<EmptyState icon="sword" title={t('tournaments.heroes.empty')} />}
      />
      <ConfirmDialog
        open={pendingChange !== null}
        tone={pendingChange?.enabled ? 'primary' : 'danger'}
        title={pendingChange?.enabled ? t('tournaments.heroes.enableTitle', { count: pendingChange.ids.length }) : t('tournaments.heroes.disableTitle', { count: pendingChange?.ids.length ?? 0 })}
        message={t('tournaments.heroes.changeMessage')}
        warning={pendingChange && !pendingChange.enabled ? t('tournaments.heroes.disableWarning') : undefined}
        confirmLabel={pendingChange?.enabled ? t('tournaments.heroes.enable') : t('tournaments.heroes.disable')}
        onClose={() => setPendingChange(null)}
        onConfirm={async (reason) => {
          if (!pendingChange) return;
          await mutate.mutateAsync({ ...pendingChange, reason });
          setSelected(new Set());
          toast.success(t('tournaments.heroes.updated', { count: pendingChange.ids.length }));
        }}
      />
    </Card>
  );
}
