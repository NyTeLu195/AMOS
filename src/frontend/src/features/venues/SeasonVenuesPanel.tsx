import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, EmptyState, ErrorAlert, ErrorState, Input, LoadingState, useToast } from '@/components/ui';
import { useVenues, venuesApi } from '@/features/prematch/api';
import type { SeasonVenues, SeasonVenuesRequest } from '@/features/prematch/types';
import { useSeasonVenues, useVenueMutation } from './hooks';
import { VenueSelect } from './VenueSelect';

interface RoundDraft {
  key: number;
  round: string;
  venueId: string;
}

interface StageDraft {
  stageId: string;
  stageName: string;
  venueId: string;
  rounds: RoundDraft[];
}

interface Draft {
  venueId: string;
  stages: StageDraft[];
}

/** Comparable form of a draft (row keys stripped). */
const normalize = (d: Draft) =>
  JSON.stringify({
    venueId: d.venueId,
    stages: d.stages.map((s) => ({ stageId: s.stageId, venueId: s.venueId, rounds: s.rounds.map((r) => [r.round.trim(), r.venueId]) })),
  });

const parseRound = (raw: string): number | null => {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isInteger(n) && n >= 1 ? n : null;
};

/**
 * Venue assignment of a season (ADR-055): the season default, a venue per stage (empty = same as season) and per-round
 * overrides inside a stage. Saved as a whole (PUT replaces the assignment). Read-only without Tournaments.Manage.
 */
export function SeasonVenuesPanel({ seasonId, canEdit }: { seasonId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const query = useSeasonVenues(seasonId);
  const venues = useVenues(true);
  const nextKey = useRef(0);

  const toDraft = (data: SeasonVenues): Draft => ({
    venueId: data.venueId ?? '',
    stages: data.stages.map((s) => ({
      stageId: s.stageId,
      stageName: s.stageName,
      venueId: s.venueId ?? '',
      rounds: s.rounds.map((r) => ({ key: nextKey.current++, round: String(r.round), venueId: r.venueId })),
    })),
  });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (query.data) {
      setDraft(toDraft(query.data));
      setSubmitted(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);

  const save = useVenueMutation((body: SeasonVenuesRequest) => venuesApi.setSeasonVenues(seasonId, body));

  const saved = useMemo(() => (query.data ? normalize(toDraft(query.data)) : ''), [query.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = draft !== null && normalize(draft) !== saved;

  const venueName = (id: string) => {
    const v = venues.data?.find((x) => x.id === id);
    return v ? `${v.code} — ${v.name}` : '…';
  };
  const noActiveVenues = venues.data !== undefined && !venues.data.some((v) => v.isActive);

  if (query.isLoading || (!draft && !query.error)) return <LoadingState />;
  if (query.error || !draft) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const updateStage = (stageId: string, patch: (s: StageDraft) => StageDraft) =>
    setDraft((d) => (d ? { ...d, stages: d.stages.map((s) => (s.stageId === stageId ? patch(s) : s)) } : d));
  const updateRound = (stageId: string, key: number, patch: Partial<RoundDraft>) =>
    updateStage(stageId, (s) => ({ ...s, rounds: s.rounds.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));

  const roundErrors = (s: StageDraft, r: RoundDraft) => {
    const n = parseRound(r.round);
    const roundError =
      n === null
        ? t('venues.season.roundInvalid')
        : s.rounds.findIndex((x) => parseRound(x.round) === n) !== s.rounds.indexOf(r)
          ? t('venues.season.roundDuplicate')
          : undefined;
    const venueError = !r.venueId ? t('venues.season.venueRequired') : undefined;
    return { round: roundError, venue: venueError };
  };
  const invalid = draft.stages.some((s) => s.rounds.some((r) => {
    const e = roundErrors(s, r);
    return e.round || e.venue;
  }));

  const submit = async () => {
    setSubmitted(true);
    if (invalid || save.isPending) return;
    setError(null);
    try {
      await save.mutateAsync({
        venueId: draft.venueId || null,
        stages: draft.stages.map((s) => ({
          stageId: s.stageId,
          venueId: s.venueId || null,
          rounds: s.rounds.map((r) => ({ round: parseRound(r.round)!, venueId: r.venueId })),
        })),
      });
      toast.success(t('venues.season.saved'));
    } catch (err) {
      setError(err);
    }
  };

  const reset = () => {
    if (query.data) setDraft(toDraft(query.data));
    setSubmitted(false);
    setError(null);
  };

  const seasonInherit = draft.venueId ? t('venues.season.inheritSeason', { name: venueName(draft.venueId) }) : t('venues.season.inheritSeasonNone');

  return (
    <div className="stack">
      {!canEdit && <Alert tone="info">{t('venues.season.readOnly')}</Alert>}
      {canEdit && noActiveVenues && (
        <Alert tone="warning" detail={<Link to="/venues">{t('venues.season.openCatalog')}</Link>}>
          {t('venues.season.noVenues')}
        </Alert>
      )}
      <ErrorAlert error={error} />
      {submitted && invalid && <Alert tone="danger">{t('ui.states.validation')}</Alert>}

      <Card title={t('venues.season.defaultTitle')} subtitle={t('venues.season.defaultHint')}>
        <div className="form-row">
          <VenueSelect
            label={t('venues.season.defaultVenue')}
            value={draft.venueId}
            disabled={!canEdit}
            onChange={(venueId) => setDraft({ ...draft, venueId })}
          />
        </div>
      </Card>

      <Card title={t('venues.season.stagesTitle')} subtitle={t('venues.season.stagesHint')}>
        {draft.stages.length === 0 ? (
          <EmptyState icon="bracket" title={t('venues.season.noStages')} />
        ) : (
          <div className="stack">
            {draft.stages.map((s, index) => {
              return (
                <section
                  key={s.stageId}
                  className="stack-sm"
                  style={index > 0 ? { borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)' } : undefined}
                >
                  <strong>{s.stageName}</strong>
                  <div className="form-row">
                    <VenueSelect
                      label={t('venues.season.stageVenue')}
                      value={s.venueId}
                      emptyLabel={seasonInherit}
                      disabled={!canEdit}
                      onChange={(venueId) => updateStage(s.stageId, (x) => ({ ...x, venueId }))}
                    />
                  </div>
                  <div className="row-between">
                    <span className="subtle">{t('venues.season.rounds')}</span>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="plus"
                        onClick={() =>
                          updateStage(s.stageId, (x) => {
                            const max = x.rounds.reduce((m, r) => Math.max(m, parseRound(r.round) ?? 0), 0);
                            return { ...x, rounds: [...x.rounds, { key: nextKey.current++, round: String(max + 1), venueId: '' }] };
                          })
                        }
                      >
                        {t('venues.season.addRound')}
                      </Button>
                    )}
                  </div>
                  {s.rounds.length === 0 ? (
                    <div className="subtle">{t('venues.season.noRounds')}</div>
                  ) : (
                    s.rounds.map((r) => {
                      const e = submitted ? roundErrors(s, r) : { round: undefined, venue: undefined };
                      return (
                        <div key={r.key} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                          <div style={{ width: 120, flex: '0 0 auto' }}>
                            <Input
                              aria-label={t('venues.season.round')}
                              placeholder={t('venues.season.round')}
                              type="number"
                              min={1}
                              value={r.round}
                              disabled={!canEdit}
                              onChange={(ev) => updateRound(s.stageId, r.key, { round: ev.target.value })}
                              error={e.round}
                            />
                          </div>
                          <div className="grow">
                            <VenueSelect
                              value={r.venueId}
                              required
                              disabled={!canEdit}
                              onChange={(venueId) => updateRound(s.stageId, r.key, { venueId })}
                              error={e.venue}
                            />
                          </div>
                          {canEdit && (
                            <Button
                              variant="danger-ghost"
                              iconOnly
                              icon="trash"
                              label={t('venues.season.removeRound')}
                              onClick={() => updateStage(s.stageId, (x) => ({ ...x, rounds: x.rounds.filter((y) => y.key !== r.key) }))}
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                </section>
              );
            })}
          </div>
        )}
      </Card>

      {canEdit && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button disabled={!dirty || save.isPending} onClick={reset}>
            {t('venues.season.reset')}
          </Button>
          <Button variant="primary" icon="check" loading={save.isPending} disabled={!dirty} onClick={() => void submit()}>
            {t('venues.season.save')}
          </Button>
        </div>
      )}
    </div>
  );
}
