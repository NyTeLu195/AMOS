import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, ErrorAlert, ErrorState, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useTournamentLabels } from '@/features/tournaments/labels';
import type { StageDto } from '@/features/tournaments/types';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, useBracket, useCompetitionMutation } from '../api';
import { BracketView, bracketProgress } from '../components/BracketView';
import { TeamCell } from '../components/TeamCell';
import { teamLabel, useCompetitionLabels } from '../labels';
import { BRACKET_FORMATS, type BracketDto, type BracketFormat, type BracketNodeDto, type BracketRequest, type StandingRowDto } from '../types';
import type { SeasonTeamIndex } from './shared';

/**
 * Elimination brackets (§8): seeds → preview → apply; persisted bracket view with progress, manual progression,
 * slot fixes and node match creation.
 */
export function BracketPanel({
  stageId,
  stageType,
  teams,
  stages = [],
}: {
  stageId: string;
  stageType: string;
  teams: SeasonTeamIndex;
  /** Stages of the season (sorted): the earlier ones can provide the qualified teams. */
  stages?: StageDto[];
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.CompetitionManage);
  const query = useBracket(stageId);
  const [progressing, setProgressing] = useState(false);
  const [fixing, setFixing] = useState<BracketNodeDto | null>(null);
  const [creating, setCreating] = useState<BracketNodeDto | null>(null);
  const progress = useCompetitionMutation((reason: string) => competitionApi.progressBracket(stageId, reason), [['matches']]);
  const createMatch = useCompetitionMutation(({ id, reason }: { id: string; reason: string }) => competitionApi.createNodeMatch(id, reason), [['matches']]);

  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const bracket = query.data;
  if (!bracket) {
    return canManage ? (
      <BracketGenerator stageId={stageId} stageType={stageType} teams={teams} stages={stages} />
    ) : (
      <Alert tone="info">{t('competition.engine.bracket.none')}</Alert>
    );
  }

  const p = bracketProgress(bracket);
  return (
    <div className="stack">
      <div className="row-between">
        <div className="row">
          <Badge tone="primary">{bracket.format ? labels.bracketFormat(bracket.format) : '—'}</Badge>
          <Badge tone={bracket.autoProgression ? 'success' : 'neutral'}>
            {bracket.autoProgression ? t('competition.engine.bracket.autoOn') : t('competition.engine.bracket.autoOff')}
          </Badge>
          <span className="muted">{t('competition.engine.bracket.progress', { done: p.done, total: p.total })}</span>
          <progress className="comp-progress" max={Math.max(p.total, 1)} value={p.done} />
        </div>
        {canManage && (
          <Button icon="chevronRight" onClick={() => setProgressing(true)}>
            {t('competition.engine.bracket.progressAction')}
          </Button>
        )}
      </div>
      {bracket.warnings.map((w, i) => (
        <Alert key={i} tone="warning">
          {w.nodeCode}: {labels.warning(w.code)}
        </Alert>
      ))}
      <BracketView
        bracket={bracket}
        actions={
          canManage
            ? (n) => (
                <>
                  {n.id &&
                    n.state !== 'Completed' &&
                    n.state !== 'Bye' &&
                    (!n.matchId || n.matchStatus === 'Scheduled' || n.matchStatus === 'Postponed') && (
                      <Button size="sm" variant="ghost" icon="edit" onClick={() => setFixing(n)}>
                        {t('competition.engine.bracket.fixTeams')}
                      </Button>
                    )}
                  {n.id && n.state === 'Ready' && !n.matchId && (
                    <Button size="sm" variant="ghost" icon="plus" onClick={() => setCreating(n)}>
                      {t('competition.engine.bracket.createMatch')}
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />
      <ConfirmDialog
        open={progressing}
        tone="primary"
        title={t('competition.engine.bracket.progressTitle')}
        message={t('competition.engine.bracket.progressMessage')}
        onConfirm={async (reason) => {
          const r = await progress.mutateAsync(reason);
          toast.success(t('competition.engine.bracket.progressed'));
          r.warnings.forEach((w) => toast.warning(`${w.nodeCode}: ${labels.warning(w.code)}`));
        }}
        onClose={() => setProgressing(false)}
      />
      <ConfirmDialog
        open={!!creating}
        tone="primary"
        title={t('competition.engine.bracket.createMatchTitle', { code: creating?.code ?? '' })}
        message={creating ? t('competition.engine.bracket.createMatchMessage', { a: teamLabel(creating.teamA), b: teamLabel(creating.teamB) }) : undefined}
        onConfirm={async (reason) => {
          await createMatch.mutateAsync({ id: creating!.id!, reason });
          toast.success(t('competition.engine.matchesCreated', { count: 1 }));
        }}
        onClose={() => setCreating(null)}
      />
      <NodeTeamsModal node={fixing} teams={teams} onClose={() => setFixing(null)} />
    </div>
  );
}

/** Where the qualified teams of an earlier stage were read from. */
type QualifiedSource = 'standings' | 'swiss';

/**
 * Qualified teams of an earlier stage, best first. The teams marked Qualified in the stage standings
 * (automatic or manual decision) are taken; for a Swiss stage without any, the teams that reached the wins
 * limit (Advanced). Order: official rank; for a Swiss stage the Swiss record first (3-0 before 3-1 before 3-2),
 * then official rank, game difference and seed.
 */
async function qualifiedTeamsOf(stage: StageDto): Promise<{ teamIds: string[]; source: QualifiedSource }> {
  const table = await competitionApi.standings({ seasonId: stage.seasonId, stageId: stage.id, groupId: null });
  const rankOf = (r: StandingRowDto) => r.officialRank ?? r.effectiveRank;
  const qualified = table.rows.filter((r) => r.qualificationStatus === 'Qualified').sort((a, b) => rankOf(a) - rankOf(b));
  if (stage.type !== 'Swiss') return { teamIds: qualified.map((r) => r.teamId), source: 'standings' };

  const swiss = await competitionApi.previewSwiss(stage.id, { groupId: null, round: null });
  const record = new Map(swiss.standings.map((s, i) => [s.team.teamId, { w: s.matchWins, l: s.matchLosses, i }]));
  const rank = new Map(qualified.map((r) => [r.teamId, rankOf(r)]));
  const picked = qualified.length > 0 ? qualified.map((r) => r.teamId) : swiss.standings.filter((s) => s.status === 'Advanced').map((s) => s.team.teamId);
  const none = { w: -1, l: Number.MAX_SAFE_INTEGER, i: Number.MAX_SAFE_INTEGER };
  picked.sort((a, b) => {
    const x = record.get(a) ?? none;
    const y = record.get(b) ?? none;
    return y.w - x.w || x.l - y.l || (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || x.i - y.i;
  });
  return { teamIds: picked, source: qualified.length > 0 ? 'standings' : 'swiss' };
}

function BracketGenerator({ stageId, stageType, teams, stages }: { stageId: string; stageType: string; teams: SeasonTeamIndex; stages: StageDto[] }) {
  const { t } = useTranslation();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const stageLabels = useTournamentLabels();
  const current = stages.find((s) => s.id === stageId);
  const earlier = current ? stages.filter((s) => s.order < current.order) : [];
  const [sourceId, setSourceId] = useState('');
  const [taking, setTaking] = useState(false);
  const [taken, setTaken] = useState<{ count: number; stage: string; source: QualifiedSource } | null>(null);
  const [takeError, setTakeError] = useState<unknown>(null);
  const [noneFrom, setNoneFrom] = useState<string | null>(null);
  const source = earlier.find((s) => s.id === sourceId) ?? earlier[earlier.length - 1];
  const [format, setFormat] = useState<BracketFormat>(stageType === 'DoubleElimination' ? 'DoubleElimination' : 'SingleElimination');
  const [seeds, setSeeds] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [createMatches, setCreateMatches] = useState(true);
  const [result, setResult] = useState<BracketDto | null>(null);
  const [resultKey, setResultKey] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const preview = useCompetitionMutation((body: BracketRequest) => competitionApi.previewBracket(stageId, body));
  const apply = useCompetitionMutation((body: BracketRequest) => competitionApi.applyBracket(stageId, body), [['matches']]);

  useEffect(() => {
    setSeeds(teams.teams.map((x) => x.teamId));
    setExcluded(new Set());
  }, [teams.teams]);

  const seedTeamIds = seeds.filter((id) => !excluded.has(id));
  const body: BracketRequest = { format, seedTeamIds, createMatches, reason: null };
  const key = JSON.stringify(body);
  const fresh = result !== null && resultKey === key;

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= seeds.length) return;
    const next = [...seeds];
    [next[i], next[j]] = [next[j], next[i]];
    setSeeds(next);
  };

  /** Seeds = the qualified teams of the source stage in rank order; every other team is left out (still listed). */
  const takeQualified = async () => {
    if (!source) return;
    setTaking(true);
    setTakeError(null);
    setTaken(null);
    setNoneFrom(null);
    try {
      const q = await qualifiedTeamsOf(source);
      if (q.teamIds.length === 0) {
        setNoneFrom(source.name);
        return;
      }
      const picked = new Set(q.teamIds);
      setSeeds([...q.teamIds, ...teams.teams.map((x) => x.teamId).filter((id) => !picked.has(id))]);
      setExcluded(new Set(teams.teams.map((x) => x.teamId).filter((id) => !picked.has(id))));
      setTaken({ count: q.teamIds.length, stage: source.name, source: q.source });
    } catch (e) {
      setTakeError(e);
    } finally {
      setTaking(false);
    }
  };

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

  let seedNo = 0;
  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.bracket.intro')}</p>
      {earlier.length > 0 && source && (
        <div className="stack-sm">
          <div className="toolbar">
            <Select
              label={t('competition.engine.bracket.fromStage')}
              value={source.id}
              onChange={(e) => setSourceId(e.target.value)}
              options={earlier.map((s) => ({ value: s.id, label: `${s.name} · ${stageLabels.stageType(s.type)}` }))}
            />
            <div className="comp-toolbar-actions">
              <Button icon="download" loading={taking} onClick={() => void takeQualified()}>
                {t('competition.engine.bracket.takeQualified')}
              </Button>
            </div>
          </div>
          {taken && (
            <Alert tone="success">
              {t(`competition.engine.bracket.taken.${taken.source}`, { count: taken.count, stage: taken.stage })}
            </Alert>
          )}
          {noneFrom && <Alert tone="warning">{t('competition.engine.bracket.noneQualified', { stage: noneFrom })}</Alert>}
          <ErrorAlert error={takeError} />
        </div>
      )}
      <div className="toolbar">
        <Select
          label={t('competition.engine.bracket.format')}
          value={format}
          onChange={(e) => setFormat(e.target.value as BracketFormat)}
          options={BRACKET_FORMATS.map((f) => ({ value: f, label: labels.bracketFormat(f) }))}
        />
        <Checkbox label={t('competition.engine.bracket.createMatches')} checked={createMatches} onChange={(e) => setCreateMatches(e.target.checked)} />
        <div className="comp-toolbar-actions">
          <Button icon="eye" loading={preview.isPending} disabled={seedTeamIds.length < 2} onClick={() => void runPreview()}>
            {t('competition.engine.preview')}
          </Button>
          <Button variant="primary" icon="check" disabled={!fresh} onClick={() => setConfirming(true)}>
            {t('competition.engine.bracket.apply')}
          </Button>
        </div>
      </div>
      <div className="grid-2 comp-draw">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('competition.engine.include')}</th>
                <th className="num">{t('competition.engine.bracket.seedOrder')}</th>
                <th>{t('competition.standings.columns.team')}</th>
                <th className="num">{t('competition.engine.seed')}</th>
                <th>{t('competition.manualRank.order')}</th>
              </tr>
            </thead>
            <tbody>
              {seeds.map((id, i) => {
                const inc = !excluded.has(id);
                if (inc) seedNo++;
                return (
                  <tr key={id} className={inc ? undefined : 'comp-row--out'}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={t('competition.engine.include')}
                        checked={inc}
                        onChange={(e) =>
                          setExcluded((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.delete(id);
                            else n.add(id);
                            return n;
                          })
                        }
                      />
                    </td>
                    <td className="num comp-strong">{inc ? seedNo : '—'}</td>
                    <td>
                      <TeamCell team={teams.ref(id)} />
                    </td>
                    <td className="num">{teams.byId.get(id)?.seed ?? '—'}</td>
                    <td className="nowrap">
                      <Button size="sm" variant="ghost" iconOnly icon="chevronDown" className="comp-up" label={t('competition.manualRank.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button size="sm" variant="ghost" iconOnly icon="chevronDown" label={t('competition.manualRank.moveDown')} disabled={i === seeds.length - 1} onClick={() => move(i, 1)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="stack-sm">
          <ErrorAlert error={error} />
          {result && !fresh && <Alert tone="warning">{t('competition.engine.previewStale')}</Alert>}
          {result ? (
            <>
              {result.warnings.map((w, i) => (
                <Alert key={i} tone="warning">
                  {w.nodeCode}: {labels.warning(w.code)}
                </Alert>
              ))}
              <BracketView bracket={result} />
            </>
          ) : (
            <p className="subtle">{t('competition.engine.bracket.previewHint')}</p>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.engine.bracket.applyTitle')}
        message={t('competition.engine.bracket.applyMessage', { count: seedTeamIds.length, format: labels.bracketFormat(format) })}
        onConfirm={async (reason) => {
          await apply.mutateAsync({ ...body, reason });
          toast.success(t('competition.engine.bracket.applied'));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

function NodeTeamsModal({ node, teams, onClose }: { node: BracketNodeDto | null; teams: SeasonTeamIndex; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = useCompetitionMutation((body: { teamAId: string | null; teamBId: string | null; reason: string }) =>
    competitionApi.setNodeTeams(node!.id!, body),
    [['matches']],
  );

  useEffect(() => {
    if (!node) return;
    setA(node.teamA?.teamId ?? '');
    setB(node.teamB?.teamId ?? '');
    setReason('');
    setTouched(false);
    setError(null);
  }, [node]);

  const options = [{ value: '', label: t('competition.engine.bracket.tbd') }, ...teams.teams.map((x) => ({ value: x.teamId, label: `${x.shortName} · ${x.fullName}` }))];
  const reasonMissing = reason.trim().length === 0;
  const same = !!a && a === b;

  const submit = async () => {
    setTouched(true);
    if (reasonMissing || same) return;
    setError(null);
    try {
      await save.mutateAsync({ teamAId: a || null, teamBId: b || null, reason: reason.trim() });
      toast.success(t('competition.engine.bracket.teamsSaved'));
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Modal
      open={!!node}
      title={t('competition.engine.bracket.fixTeamsTitle', { code: node?.code ?? '' })}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="form">
        <p className="muted">{t('competition.engine.bracket.fixTeamsIntro')}</p>
        {node?.matchId && <Alert tone="warning">{t('competition.engine.bracket.fixTeamsMatchWarning')}</Alert>}
        <div className="form-row">
          <Select label={t('competition.tieBreak.teamA')} value={a} onChange={(e) => setA(e.target.value)} options={options} />
          <Select
            label={t('competition.tieBreak.teamB')}
            value={b}
            onChange={(e) => setB(e.target.value)}
            options={options}
            error={touched && same ? t('errors.COMPETITION_PAIRING_TEAMS_MUST_DIFFER') : undefined}
          />
        </div>
        {node && (
          <p className="subtle">
            {t('competition.engine.bracket.currentTeams')}: <TeamCell team={node.teamA} size={16} /> · <TeamCell team={node.teamB} size={16} />
          </p>
        )}
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          required
          onChange={(e) => setReason(e.target.value)}
          error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}
