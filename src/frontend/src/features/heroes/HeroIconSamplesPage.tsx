import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, ErrorState, LoadingState, PageHeader, Pagination, useToast } from '@/components/ui';
import { HeroAvatar, useHeroCatalog, type HeroCatalog } from '@/features/matches';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { api } from '@/lib/api/client';
import type { PagedResult } from '@/lib/api/types';
import './heroes.css';

/** HeroIconSamplesController (ADR-057): in-game icons learned by the ban screen check. */
export interface HeroIconSampleDto {
  id: string;
  heroId: string;
  createdAt: string;
  createdByName: string | null;
  /** An in-game icon of another hero is (nearly) the same picture: one of the two has the wrong hero. */
  conflictHeroId: string | null;
  conflictDistance: number | null;
  /** The hero this icon looks most like, ignoring itself. */
  closestHeroId: string | null;
  closestDistance: number | null;
}

const PAGE_SIZE = 48;
const samplesKey = ['hero-icon-samples'] as const;

const samplesApi = {
  list: (q: { heroId?: string; conflictsOnly: boolean; page: number }) =>
    api.get<PagedResult<HeroIconSampleDto>>('/api/hero-icon-samples', { heroId: q.heroId, conflictsOnly: q.conflictsOnly, page: q.page, pageSize: PAGE_SIZE }),
  image: (id: string) => api.blob(`/api/hero-icon-samples/${encodeURIComponent(id)}/image`),
  relabel: (id: string, heroId: string) => api.put(`/api/hero-icon-samples/${encodeURIComponent(id)}/hero`, { heroId }),
  remove: (id: string) => api.delete(`/api/hero-icon-samples/${encodeURIComponent(id)}`),
};

/** Protected sample image (bearer token) shown through an object URL. */
function SampleImage({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let created: string | null = null;
    let alive = true;
    void samplesApi
      .image(id)
      .then((blob) => {
        if (!alive) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [id]);
  return <span className="icon-sample__img">{url ? <img src={url} alt="" width={80} height={80} /> : null}</span>;
}

function SampleCard({
  sample,
  catalog,
  heroOptions,
  onChanged,
}: {
  sample: HeroIconSampleDto;
  catalog: HeroCatalog;
  heroOptions: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const errorText = useErrorText();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const hero = catalog.get(sample.heroId);
  const conflict = sample.conflictHeroId ? catalog.get(sample.conflictHeroId) : undefined;
  const closest = sample.closestHeroId && sample.closestHeroId !== sample.heroId ? catalog.get(sample.closestHeroId) : undefined;

  const relabel = async (heroId: string) => {
    if (!heroId || heroId === sample.heroId) return;
    setBusy(true);
    try {
      await samplesApi.relabel(sample.id, heroId);
      toast.success(t('heroes.iconSamples.relabelled', { hero: catalog.get(heroId)?.name ?? '' }));
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`icon-sample${sample.conflictHeroId ? ' icon-sample--conflict' : ''}`}>
      <div className="icon-sample__pair">
        <SampleImage id={sample.id} />
        <HeroAvatar hero={hero} size={80} />
      </div>
      <div className="icon-sample__hero">{hero?.name ?? '?'}</div>
      {conflict && (
        <Badge tone="danger" title={t('heroes.iconSamples.conflictHint')}>
          {t('heroes.iconSamples.conflict', { hero: conflict.name })}
        </Badge>
      )}
      {!conflict && closest && <span className="subtle icon-sample__note">{t('heroes.iconSamples.closest', { hero: closest.name })}</span>}
      <span className="subtle icon-sample__note">
        {sample.createdByName ?? '—'} · {format.dateTime(sample.createdAt)}
      </span>
      <select className="select" value="" disabled={busy} onChange={(e) => void relabel(e.target.value)} aria-label={t('heroes.iconSamples.relabel')}>
        <option value="">{t('heroes.iconSamples.relabel')}</option>
        {sample.conflictHeroId && conflict && <option value={sample.conflictHeroId}>{conflict.name}</option>}
        {heroOptions
          .filter((h) => h.id !== sample.heroId && h.id !== sample.conflictHeroId)
          .map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
      </select>
      <Button size="sm" variant="ghost" icon="trash" disabled={busy} onClick={() => setConfirmDelete(true)}>
        {t('heroes.iconSamples.delete')}
      </Button>
      <ConfirmDialog
        open={confirmDelete}
        title={t('heroes.iconSamples.deleteTitle')}
        message={t('heroes.iconSamples.deleteMessage', { hero: hero?.name ?? '' })}
        confirmLabel={t('heroes.iconSamples.delete')}
        tone="danger"
        requireReason={false}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await samplesApi.remove(sample.id);
          toast.success(t('heroes.iconSamples.deleted'));
          setConfirmDelete(false);
          onChanged();
        }}
      />
    </li>
  );
}

/**
 * In-game hero icons learned from confirmed ban screen checks (ADR-057). A wrong confirmation teaches a wrong picture:
 * samples whose picture is also learned for another hero are flagged so staff can correct the hero or delete them.
 */
export default function HeroIconSamplesPage() {
  const { t } = useTranslation();
  const catalog = useHeroCatalog();
  const queryClient = useQueryClient();
  const [heroId, setHeroId] = useState('');
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...samplesKey, heroId, conflictsOnly, page],
    queryFn: () => samplesApi.list({ heroId: heroId || undefined, conflictsOnly, page }),
    placeholderData: keepPreviousData,
  });
  const heroOptions = useMemo(() => [...catalog.heroes].sort((a, b) => a.name.localeCompare(b.name)), [catalog.heroes]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: samplesKey });

  return (
    <div className="page">
      <PageHeader title={t('nav.heroIconSamples')} subtitle={t('heroes.iconSamples.subtitle')} />
      <Alert tone="info">{t('heroes.iconSamples.help')}</Alert>
      <div className="icon-samples__filters">
        <select
          className="select"
          value={heroId}
          onChange={(e) => {
            setHeroId(e.target.value);
            setPage(1);
          }}
          aria-label={t('heroes.iconSamples.hero')}
        >
          <option value="">{t('heroes.iconSamples.allHeroes')}</option>
          {heroOptions.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <Checkbox
          label={t('heroes.iconSamples.conflictsOnly')}
          checked={conflictsOnly}
          onChange={(e) => {
            setConflictsOnly(e.target.checked);
            setPage(1);
          }}
        />
        {query.data && <span className="subtle">{t('heroes.iconSamples.count', { count: query.data.totalCount })}</span>}
      </div>
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data || query.data.items.length === 0 ? (
        <EmptyState icon="image" title={conflictsOnly ? t('heroes.iconSamples.noConflicts') : t('heroes.iconSamples.empty')} />
      ) : (
        <>
          <ul className="icon-samples">
            {query.data.items.map((s) => (
              <SampleCard key={s.id} sample={s} catalog={catalog} heroOptions={heroOptions} onChanged={refresh} />
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data.totalCount} onPage={setPage} />
        </>
      )}
    </div>
  );
}
