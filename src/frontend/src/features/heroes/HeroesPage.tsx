import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  type Column,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import { heroKeys, useHeroClasses, useHeroes } from './api';
import { normalizeSearch, useHeroLabels, useUtcFormat } from './helpers';
import { HeroDetailModal } from './HeroDetailModal';
import { GameHeroIdsDialog } from './GameHeroIdsDialog';
import { parseGameHeroList, type GameHeroRow } from './gameHeroIds';
import { ClassBadges, HeroAvatar, PositionBadges, StatusBadge } from './HeroBits';
import { HERO_LANES, HERO_STATUSES, HeroRealtimeEvents, type HeroDto } from './types';
import './heroes.css';

type View = 'grid' | 'table';
const NO_POSITION = '__none';

/** Hero catalog (§14): search/filter, localized names, positions, status; Admin edits via the detail dialog. */
export default function HeroesPage() {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const fmt = useUtcFormat();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.HeroesManage);
  const canSync = hasPermission(Permissions.HeroSyncExecute) || hasPermission(Permissions.HeroSyncViewHistory);
  const gameIdsFile = useRef<HTMLInputElement>(null);
  const [gameIds, setGameIds] = useState<{ fileName: string; rows: GameHeroRow[] } | null>(null);
  const [gameIdsNote, setGameIdsNote] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  /** Game's hero list (CSV id + name): matched to the catalog by name, reviewed in a dialog before saving. */
  const openGameIds = async (file: File | undefined) => {
    if (gameIdsFile.current) gameIdsFile.current.value = '';
    if (!file) return;
    setGameIdsNote(null);
    const rows = parseGameHeroList(await file.text());
    if (!rows) setGameIdsNote({ tone: 'danger', text: t('heroes.gameIds.notList') });
    else setGameIds({ fileName: file.name, rows });
  };

  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [position, setPosition] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<View>('grid');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const heroes = useHeroes();
  const classes = useHeroClasses();

  useRealtimeEvent(HeroRealtimeEvents.syncCompleted, () => {
    void queryClient.invalidateQueries({ queryKey: heroKeys.all });
  });

  const filtered = useMemo(() => {
    const list = heroes.data;
    if (!list) return undefined;
    const q = normalizeSearch(search);
    return list
      .filter((h) => {
        if (status && h.status !== status) return false;
        if (classId && !h.classes.some((c) => c.id === classId)) return false;
        if (position === NO_POSITION && h.positions.length > 0) return false;
        if (position && position !== NO_POSITION && !h.positions.some((p) => p.position === position)) return false;
        if (!q) return true;
        return [h.code, h.defaultName, ...h.localizedNames.map((n) => n.name)].some((s) => normalizeSearch(s).includes(q));
      })
      .sort((a, b) => labels.name(a).localeCompare(labels.name(b), labels.language));
  }, [heroes.data, search, classId, position, status, labels]);

  const selected = heroes.data?.find((h) => h.id === selectedId) ?? null;
  const total = heroes.data?.length ?? 0;
  const inactive = heroes.data?.filter((h) => h.status === 'Inactive').length ?? 0;

  const columns: Column<HeroDto>[] = [
    {
      key: 'hero',
      header: t('heroes.columns.hero'),
      sortValue: (h) => labels.name(h),
      render: (h) => (
        <button type="button" className="hero-cell" onClick={() => setSelectedId(h.id)}>
          <HeroAvatar hero={h} size={32} />
          <span>
            <span className="hero-cell__name">{labels.name(h)}</span>
            <span className="table__cell-sub mono">{h.code}</span>
          </span>
        </button>
      ),
    },
    { key: 'gameId', header: t('heroes.columns.gameId'), className: 'nowrap', sortValue: (h) => h.gameHeroId, render: (h) => h.gameHeroId ?? <span className="subtle">–</span> },
    { key: 'classes', header: t('heroes.columns.classes'), sortValue: (h) => h.classes.map((c) => c.name).join(', '), render: (h) => <ClassBadges hero={h} /> },
    { key: 'positions', header: t('heroes.columns.positions'), sortValue: (h) => h.positions.map((p) => labels.lane(p.position)).join(', '), render: (h) => <PositionBadges hero={h} /> },
    {
      key: 'names',
      header: t('heroes.columns.names'),
      className: 'nowrap',
      sortValue: (h) => h.localizedNames.length,
      render: (h) => <span className={h.localizedNames.length === 0 ? 'subtle' : undefined}>{t('heroes.namesCount', { count: h.localizedNames.length })}</span>,
    },
    { key: 'status', header: t('heroes.columns.status'), sortValue: (h) => labels.status(h.status), render: (h) => <StatusBadge hero={h} /> },
    { key: 'updated', header: t('heroes.columns.updatedAt'), className: 'nowrap', sortValue: (h) => h.updatedAt, render: (h) => fmt.dateTime(h.updatedAt) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (h) => (
        <Button size="sm" variant="ghost" icon={canManage ? 'edit' : 'eye'} onClick={() => setSelectedId(h.id)}>
          {canManage ? t('common.edit') : t('heroes.view')}
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.heroes')}
        subtitle={t('heroes.subtitle')}
        actions={
          <>
            {canManage && (
              <>
                <input
                  ref={gameIdsFile}
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={(e) => void openGameIds(e.target.files?.[0])}
                />
                <Button icon="file" onClick={() => gameIdsFile.current?.click()}>
                  {t('heroes.gameIds.button')}
                </Button>
              </>
            )}
            {canSync && (
              <Link className="btn btn--secondary" to="/heroes/sync">
                {t('heroes.openSync')}
              </Link>
            )}
            <Button icon="refresh" onClick={() => void heroes.refetch()} loading={heroes.isFetching && !heroes.isLoading}>
              {t('common.refresh')}
            </Button>
          </>
        }
      />
      {gameIdsNote && <Alert tone={gameIdsNote.tone}>{gameIdsNote.text}</Alert>}
      <Card flush>
        <div className="toolbar">
          <div className="toolbar__search">
            <Input
              type="search"
              label={t('common.search')}
              placeholder={t('heroes.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            label={t('heroes.filters.class')}
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            options={[{ value: '', label: t('heroes.filters.allClasses') }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Select
            label={t('heroes.filters.position')}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            options={[
              { value: '', label: t('heroes.filters.allPositions') },
              ...HERO_LANES.map((l) => ({ value: l, label: labels.lane(l) })),
              { value: NO_POSITION, label: t('heroes.filters.noPosition') },
            ]}
          />
          <Select
            label={t('heroes.filters.status')}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[{ value: '', label: t('heroes.filters.allStatuses') }, ...HERO_STATUSES.map((s) => ({ value: s, label: labels.status(s) }))]}
          />
          <div className="grow" />
          <div className="hero-view-toggle" role="group" aria-label={t('heroes.viewMode')}>
            <Button size="sm" variant={view === 'grid' ? 'primary' : 'secondary'} aria-pressed={view === 'grid'} onClick={() => setView('grid')}>
              {t('heroes.viewGrid')}
            </Button>
            <Button size="sm" variant={view === 'table' ? 'primary' : 'secondary'} aria-pressed={view === 'table'} onClick={() => setView('table')}>
              {t('heroes.viewTable')}
            </Button>
          </div>
        </div>
        {heroes.data && (
          <div className="hero-summary subtle">
            {t('heroes.summary', { shown: filtered?.length ?? 0, total, inactive })}
            {!canManage && <> · {t('heroes.readOnly')}</>}
          </div>
        )}
        {view === 'table' ? (
          <DataTable
            columns={columns}
            rows={filtered}
            rowKey={(h) => h.id}
            loading={heroes.isLoading}
            error={heroes.error}
            onRetry={() => void heroes.refetch()}
            empty={<HeroesEmpty hasHeroes={total > 0} canSync={canSync} />}
          />
        ) : heroes.error && !heroes.data ? (
          <ErrorState error={heroes.error} onRetry={() => void heroes.refetch()} />
        ) : !filtered ? (
          <LoadingState />
        ) : filtered.length === 0 ? (
          <HeroesEmpty hasHeroes={total > 0} canSync={canSync} />
        ) : (
          <div className="hero-grid">
            {filtered.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`hero-card${h.status === 'Inactive' ? ' hero-card--inactive' : ''}`}
                onClick={() => setSelectedId(h.id)}
              >
                <HeroAvatar hero={h} size={64} />
                <span className="hero-card__name">{labels.name(h)}</span>
                <span className="hero-card__code mono">{h.code}</span>
                <ClassBadges hero={h} />
                <PositionBadges hero={h} compact />
                {h.status === 'Inactive' && <StatusBadge hero={h} />}
              </button>
            ))}
          </div>
        )}
      </Card>

      <HeroDetailModal hero={selected} canManage={canManage} onClose={() => setSelectedId(null)} />
      <GameHeroIdsDialog
        open={gameIds !== null}
        fileName={gameIds?.fileName ?? ''}
        rows={gameIds?.rows ?? []}
        heroes={heroes.data ?? []}
        onClose={() => setGameIds(null)}
        onSaved={(changed) => {
          setGameIds(null);
          setGameIdsNote({ tone: 'success', text: t('heroes.gameIds.saved', { count: changed }) });
          void queryClient.invalidateQueries({ queryKey: heroKeys.all });
        }}
      />
    </div>
  );
}

function HeroesEmpty({ hasHeroes, canSync }: { hasHeroes: boolean; canSync: boolean }) {
  const { t } = useTranslation();
  if (hasHeroes) return <EmptyState icon="search" title={t('heroes.noMatch')} />;
  return (
    <EmptyState
      icon="sword"
      title={t('heroes.empty')}
      description={t('heroes.emptyHint')}
      action={
        canSync ? (
          <Link className="btn btn--primary" to="/heroes/sync">
            {t('heroes.openSync')}
          </Link>
        ) : undefined
      }
    />
  );
}
