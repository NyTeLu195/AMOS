import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ConfirmDialog, ErrorAlert, Select, useToast } from '@/components/ui';
import type { GroupDto, StageDto } from '@/features/tournaments/types';
import { competitionApi, useCompetitionMutation } from '../api';
import { TeamCell } from '../components/TeamCell';
import type { RoundRobinRequest, SchedulePreviewDto } from '../types';
import type { SeasonTeamIndex } from './shared';

/** Round Robin / Double Round Robin generator (§8): preview → apply. Matches get codes but no date. */
export function RoundRobinPanel({ stage, groups, teams }: { stage: StageDto; groups: GroupDto[]; teams: SeasonTeamIndex }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [groupId, setGroupId] = useState('');
  const [legs, setLegs] = useState(stage.type === 'DoubleRoundRobin' ? '2' : '1');
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<SchedulePreviewDto | null>(null);
  const [resultKey, setResultKey] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const preview = useCompetitionMutation((body: RoundRobinRequest) => competitionApi.previewRoundRobin(stage.id, body));
  const apply = useCompetitionMutation((body: RoundRobinRequest) => competitionApi.applyRoundRobin(stage.id, body), [['matches']]);

  useEffect(() => {
    setIncluded(new Set(teams.teams.map((x) => x.teamId)));
    setResult(null);
  }, [stage.id, teams.teams]);

  const hasGroups = groups.length > 0;
  const allIncluded = teams.teams.every((x) => included.has(x.teamId));
  const body: RoundRobinRequest = {
    groupId: groupId || null,
    teamIds: hasGroups || allIncluded ? null : [...included],
    legs: Number(legs),
    reason: null,
  };
  const key = JSON.stringify(body);
  const groupName = (id: string | null) => (id ? groups.find((g) => g.id === id)?.name ?? id.slice(0, 8) : stage.name);

  const runPreview = async () => {
    setError(null);
    try {
      setResult(await preview.mutateAsync(body));
      setResultKey(key);
    } catch (e) {
      setResult(null);
      setError(e);
    }
  };

  const fresh = result !== null && resultKey === key;
  const total = result?.schedules.reduce((n, s) => n + s.matchCount, 0) ?? 0;

  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.roundRobin.intro')}</p>
      <div className="toolbar">
        {hasGroups && (
          <Select
            label={t('competition.scope.group')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            options={[{ value: '', label: t('competition.engine.allGroups') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        )}
        <Select
          label={t('competition.engine.roundRobin.legs')}
          value={legs}
          onChange={(e) => setLegs(e.target.value)}
          options={[
            { value: '1', label: t('competition.engine.roundRobin.single') },
            { value: '2', label: t('competition.engine.roundRobin.double') },
          ]}
        />
        <div className="comp-toolbar-actions">
          <Button icon="eye" loading={preview.isPending} onClick={() => void runPreview()}>
            {t('competition.engine.preview')}
          </Button>
          <Button variant="primary" icon="check" disabled={!fresh || total === 0} onClick={() => setConfirming(true)}>
            {t('competition.engine.roundRobin.apply')}
          </Button>
        </div>
      </div>

      {!hasGroups && (
        <div className="comp-chips">
          <span className="subtle">{t('competition.engine.teamsInScope')}</span>
          {teams.teams.map((x) => (
            <label key={x.teamId} className="checkbox comp-chip">
              <input
                type="checkbox"
                checked={included.has(x.teamId)}
                onChange={(e) =>
                  setIncluded((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(x.teamId);
                    else n.delete(x.teamId);
                    return n;
                  })
                }
              />
              <span>{x.shortName}</span>
            </label>
          ))}
        </div>
      )}
      {hasGroups && <p className="subtle">{t('competition.engine.roundRobin.groupsHint')}</p>}
      <ErrorAlert error={error} />
      {result && !fresh && <Alert tone="warning">{t('competition.engine.previewStale')}</Alert>}

      {result && (
        <div className="stack">
          <Alert tone="info">{t('competition.engine.roundRobin.summary', { count: total, schedules: result.schedules.length })}</Alert>
          {result.schedules.map((s) => (
            <div key={s.groupId ?? 'stage'} className="comp-group-box">
              <div className="row-between">
                <strong>{groupName(s.groupId)}</strong>
                <span className="subtle">
                  {t('competition.engine.teamCount', { count: s.teams.length })} · {t('competition.engine.matchCount', { count: s.matchCount })} ·{' '}
                  {s.legs === 2 ? t('competition.engine.roundRobin.double') : t('competition.engine.roundRobin.single')}
                </span>
              </div>
              <div className="comp-rounds">
                {s.rounds.map((r) => (
                  <div key={r.round} className="comp-round">
                    <div className="comp-round__title">{t('competition.engine.round', { round: r.round })}</div>
                    {r.pairings.map((p, i) => (
                      <div key={i} className="comp-pair">
                        <TeamCell team={p.teamA} size={18} />
                        <span className="subtle">{t('competition.engine.vs')}</span>
                        <TeamCell team={p.teamB} size={18} />
                      </div>
                    ))}
                    {r.bye && (
                      <div className="comp-pair">
                        <Badge tone="neutral">{t('competition.engine.bye')}</Badge>
                        <TeamCell team={r.bye} size={18} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.engine.roundRobin.applyTitle')}
        message={t('competition.engine.roundRobin.applyMessage', { count: total })}
        onConfirm={async (reason) => {
          const r = await apply.mutateAsync({ ...body, reason });
          setResult(null);
          toast.success(t('competition.engine.matchesCreated', { count: r.matchIds.length }));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
