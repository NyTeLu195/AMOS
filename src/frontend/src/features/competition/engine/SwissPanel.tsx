import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, ErrorAlert, Input, Select, useToast, type BadgeTone } from '@/components/ui';
import type { GroupDto } from '@/features/tournaments/types';
import { useFormat } from '@/i18n/helpers';
import { ApiError, isApiError } from '@/lib/api/errors';
import { competitionApi, useCompetitionMutation, useStageCompetitionSettings } from '../api';
import { TeamCell } from '../components/TeamCell';
import { swissPairBestOf, useBestOfOptions } from '../format';
import { signed, teamLabel, useCompetitionLabels } from '../labels';
import type { SwissApplyRequest, SwissPreviewDto, SwissPreviewRequest, SwissTeamStatus, TeamRef } from '../types';

interface EditablePair {
  a: string;
  b: string;
  /** Best Of of the pair: '' = stage/season Best Of. */
  bestOf: string;
  /** The Best Of was chosen by hand (it is no longer re-suggested when the teams change). */
  bestOfTouched?: boolean;
  /** Flags of the suggested pair; cleared once the pair is edited. */
  isRematch?: boolean;
  isFloat?: boolean;
}

const STATUS_TONE: Record<SwissTeamStatus, BadgeTone> = {
  Active: 'info',
  Advanced: 'success',
  Eliminated: 'danger',
};

const boString = (n: number | null | undefined) => (n == null ? '' : String(n));

/**
 * Swiss pairing (§8): the preview suggests pairs by record (manual pairing preferred); every pair and the bye
 * stay editable before Apply. Rematches require explicit consent.
 */
export function SwissPanel({ stageId, groups }: { stageId: string; groups: GroupDto[] }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const settings = useStageCompetitionSettings(stageId).data;
  const bestOfOptions = useBestOfOptions(t('competition.engine.swiss.bestOfDefault'));
  const [groupId, setGroupId] = useState('');
  const [round, setRound] = useState('');
  const [result, setResult] = useState<SwissPreviewDto | null>(null);
  const [pairs, setPairs] = useState<EditablePair[]>([]);
  const [bye, setBye] = useState('');
  const [allowRematches, setAllowRematches] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const preview = useCompetitionMutation((body: SwissPreviewRequest) => competitionApi.previewSwiss(stageId, body));
  const apply = useCompetitionMutation((body: SwissApplyRequest) => competitionApi.applySwiss(stageId, body), [['matches']]);

  const allTeams: TeamRef[] = useMemo(() => result?.standings.map((s) => s.team) ?? [], [result]);
  const byId = useMemo(() => new Map(allTeams.map((x) => [x.teamId, x])), [allTeams]);
  const records = useMemo(
    () => new Map((result?.standings ?? []).map((s) => [s.team.teamId, { wins: s.matchWins, losses: s.matchLosses ?? 0 }])),
    [result],
  );
  // Advanced / Eliminated teams are no longer paired: only Active teams are offered.
  const teams: TeamRef[] = useMemo(
    () => result?.standings.filter((s) => (s.status ?? 'Active') === 'Active').map((s) => s.team) ?? [],
    [result],
  );
  const finishedCount = allTeams.length - teams.length;
  const suggestBestOf = (a: string, b: string) =>
    boString(
      swissPairBestOf(records.get(a), records.get(b), settings?.swissWinsToAdvance, settings?.swissLossesToEliminate, settings?.swissDecisiveBestOf),
    );

  const suggest = async () => {
    setError(null);
    try {
      const r = await preview.mutateAsync({ groupId: groupId || null, round: round.trim() ? Number(round) : null });
      setResult(r);
      setPairs(
        r.pairs.map((p) => ({ a: p.teamA.teamId, b: p.teamB.teamId, bestOf: boString(p.bestOf), isRematch: p.isRematch, isFloat: p.isFloat })),
      );
      setBye(r.bye?.teamId ?? '');
      setAllowRematches(r.pairs.some((p) => p.isRematch));
    } catch (e) {
      setResult(null);
      setError(e);
    }
  };

  const used = [...pairs.flatMap((p) => [p.a, p.b]), bye].filter(Boolean);
  const duplicates = new Set(used.filter((id, i) => used.indexOf(id) !== i));
  const unpaired = teams.filter((x) => !used.includes(x.teamId));
  const samePair = pairs.some((p) => p.a && p.a === p.b);
  const incomplete = pairs.some((p) => !p.a || !p.b);
  const valid = !!result && pairs.length > 0 && duplicates.size === 0 && !samePair && !incomplete;

  const edit = (i: number, side: 'a' | 'b', id: string) =>
    setPairs((ps) =>
      ps.map((p, j) => {
        if (j !== i) return p;
        const next = { a: p.a, b: p.b, [side]: id };
        // Flags of the suggestion are dropped; the Best Of is re-suggested unless it was chosen by hand.
        return { ...next, bestOf: p.bestOfTouched ? p.bestOf : suggestBestOf(next.a, next.b), bestOfTouched: p.bestOfTouched };
      }),
    );
  const editBestOf = (i: number, bestOf: string) => setPairs((ps) => ps.map((p, j) => (j === i ? { ...p, bestOf, bestOfTouched: true } : p)));
  const formatParts = [
    settings?.swissWinsToAdvance != null && t('competition.engine.swiss.advanceAt', { count: settings.swissWinsToAdvance }),
    settings?.swissLossesToEliminate != null && t('competition.engine.swiss.eliminateAt', { count: settings.swissLossesToEliminate }),
    settings?.swissDecisiveBestOf != null && t('competition.engine.swiss.decisiveAt', { n: settings.swissDecisiveBestOf }),
  ].filter((x): x is string => !!x);
  const options = [{ value: '', label: t('competition.scope.choose') }, ...teams.map((x) => ({ value: x.teamId, label: teamLabel(x) }))];

  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.swiss.intro')}</p>
      <div className="toolbar">
        {groups.length > 0 && (
          <Select
            label={t('competition.scope.group')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            options={[{ value: '', label: t('competition.engine.wholeStage') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        )}
        <Input
          label={t('competition.engine.swiss.round')}
          optional
          type="number"
          min={1}
          value={round}
          hint={t('competition.engine.swiss.roundHint')}
          onChange={(e) => setRound(e.target.value)}
        />
        <div className="comp-toolbar-actions">
          <Button icon="sync" loading={preview.isPending} onClick={() => void suggest()}>
            {t('competition.engine.swiss.suggest')}
          </Button>
        </div>
      </div>
      {formatParts.length > 0 && (
        <div className="comp-swiss-format">
          {formatParts.map((x) => (
            <Badge key={x} tone="neutral">
              {x}
            </Badge>
          ))}
        </div>
      )}
      <ErrorAlert error={error} />

      {result && (
        <div className="grid-2 comp-draw">
          <div className="stack-sm">
            <h3 className="comp-subtitle">{t('competition.engine.swiss.records', { round: result.round })}</h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('competition.standings.columns.team')}</th>
                    <th className="num" title={t('competition.engine.swiss.recordLong')}>
                      {t('competition.engine.swiss.record')}
                    </th>
                    <th className="num">{t('competition.standings.columns.gd')}</th>
                    <th>{t('competition.engine.swiss.status')}</th>
                    <th className="num">{t('competition.engine.seed')}</th>
                    <th>{t('competition.engine.bye')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.standings.map((s) => (
                    <tr key={s.team.teamId}>
                      <td>
                        <TeamCell team={s.team} />
                      </td>
                      <td className="num">
                        {s.matchWins}–{s.matchLosses ?? 0}
                      </td>
                      <td className="num">{signed(s.gameDifference, fmt.number)}</td>
                      <td>
                        <Badge tone={STATUS_TONE[s.status ?? 'Active'] ?? 'neutral'}>
                          {t(`competition.engine.swiss.statuses.${s.status ?? 'Active'}`, { defaultValue: s.status })}
                        </Badge>
                      </td>
                      <td className="num">{s.seed ?? '—'}</td>
                      <td>{s.hadBye ? t('common.yes') : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="stack-sm">
            <h3 className="comp-subtitle">{t('competition.engine.swiss.pairs', { round: result.round })}</h3>
            {result.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {labels.warning(w)}
              </Alert>
            ))}
            {pairs.map((p, i) => (
              <div key={i} className="comp-pair-edit">
                <span className="subtle">{i + 1}.</span>
                <Select aria-label={t('competition.tieBreak.teamA')} value={p.a} onChange={(e) => edit(i, 'a', e.target.value)} options={options} />
                <span className="subtle">{t('competition.engine.vs')}</span>
                <Select aria-label={t('competition.tieBreak.teamB')} value={p.b} onChange={(e) => edit(i, 'b', e.target.value)} options={options} />
                <div className="comp-pair-bo">
                  <Select
                    aria-label={t('competition.engine.swiss.bestOf')}
                    title={t('competition.engine.swiss.bestOf')}
                    value={p.bestOf}
                    onChange={(e) => editBestOf(i, e.target.value)}
                    options={bestOfOptions}
                  />
                </div>
                {p.isRematch && <Badge tone="warning">{t('competition.engine.swiss.rematch')}</Badge>}
                {p.isFloat && <Badge tone="info">{t('competition.engine.swiss.float')}</Badge>}
                <Button size="sm" variant="ghost" iconOnly icon="x" label={t('competition.engine.swiss.removePair')} onClick={() => setPairs((ps) => ps.filter((_, j) => j !== i))} />
              </div>
            ))}
            <div className="row">
              <Button size="sm" variant="ghost" icon="plus" onClick={() => setPairs((ps) => [...ps, { a: '', b: '', bestOf: '' }])}>
                {t('competition.engine.swiss.addPair')}
              </Button>
            </div>
            <Select
              label={t('competition.engine.bye')}
              value={bye}
              onChange={(e) => setBye(e.target.value)}
              options={[{ value: '', label: t('common.none') }, ...teams.map((x) => ({ value: x.teamId, label: teamLabel(x) }))]}
            />
            {finishedCount > 0 && <p className="subtle">{t('competition.engine.swiss.finishedNotPaired', { count: finishedCount })}</p>}
            {unpaired.length > 0 && (
              <Alert tone="warning">{t('competition.engine.swiss.unpaired', { teams: unpaired.map(teamLabel).join(', ') })}</Alert>
            )}
            {duplicates.size > 0 && (
              <Alert tone="danger">
                {t('competition.engine.swiss.duplicate', { teams: [...duplicates].map((id) => teamLabel(byId.get(id))).join(', ') })}
              </Alert>
            )}
            {samePair && <Alert tone="danger">{t('errors.COMPETITION_PAIRING_TEAMS_MUST_DIFFER')}</Alert>}
            <Checkbox label={t('competition.engine.swiss.allowRematches')} checked={allowRematches} onChange={(e) => setAllowRematches(e.target.checked)} />
            <div className="row">
              <Button variant="primary" icon="check" disabled={!valid} onClick={() => setConfirming(true)}>
                {t('competition.engine.swiss.apply')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.engine.swiss.applyTitle', { round: result?.round ?? '' })}
        message={t('competition.engine.swiss.applyMessage', { count: pairs.length })}
        onConfirm={async (reason) => {
          let r;
          try {
            r = await apply.mutateAsync({
              groupId: groupId || null,
              round: result!.round,
              pairings: pairs.map((p) => ({ teamAId: p.a, teamBId: p.b, bestOf: p.bestOf ? Number(p.bestOf) : null })),
              byeTeamId: bye || null,
              allowRematches,
              reason,
            });
          } catch (e) {
            // parameters.teams = ids of the finished teams: show their names instead.
            if (isApiError(e) && e.code === 'SWISS_TEAM_FINISHED' && Array.isArray(e.params.teams)) {
              const names = (e.params.teams as string[]).map((id) => (byId.has(id) ? teamLabel(byId.get(id)) : id.slice(0, 8)));
              throw new ApiError(e.status, e.code, { ...e.params, teams: names.join(', ') }, e.fieldErrors, e.correlationId);
            }
            throw e;
          }
          setResult(null);
          setPairs([]);
          toast.success(t('competition.engine.matchesCreated', { count: r.matchIds.length }));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
