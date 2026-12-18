import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ConfirmDialog, DateTimePicker, ErrorAlert, ErrorState, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { localInputToUtcIso, utcIsoToLocalInput } from '@/features/matches';
import type { StageDto } from '@/features/tournaments/types';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, useBracket, useCompetitionMutation } from '../api';
import { BracketView, bracketProgress } from '../components/BracketView';
import { TeamCell } from '../components/TeamCell';
import { teamLabel, useCompetitionLabels } from '../labels';
import { BracketSetup } from './BracketSetup';
import type { BracketNodeDto } from '../types';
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
  const [scheduling, setScheduling] = useState<BracketNodeDto | null>(null);
  const [editing, setEditing] = useState(false);
  const progress = useCompetitionMutation((reason: string) => competitionApi.progressBracket(stageId, reason), [['matches']]);
  const createMatch = useCompetitionMutation(({ id, reason }: { id: string; reason: string }) => competitionApi.createNodeMatch(id, reason), [['matches']]);

  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const bracket = query.data;
  if (!bracket) {
    return canManage ? (
      <BracketSetup stageId={stageId} stageType={stageType} teams={teams} stages={stages} bracket={null} />
    ) : (
      <Alert tone="info">{t('competition.engine.bracket.none')}</Alert>
    );
  }

  const noMatchYet = bracket.nodes.every((n) => !n.matchId);
  // Hand-drawn layout (ADR-058): steps 1 – 2 while it waits for its pairs; step 1 again at any time (once started, the
  // created matches and results are kept and the teams follow the new routes).
  if (bracket.awaitingEntries || editing) {
    return canManage ? (
      <BracketSetup
        stageId={stageId}
        stageType={stageType}
        teams={teams}
        stages={stages}
        bracket={bracket}
        onCancel={bracket.awaitingEntries ? undefined : () => setEditing(false)}
        onSaved={bracket.awaitingEntries || noMatchYet ? undefined : () => setEditing(false)}
      />
    ) : (
      <div className="stack">
        <Alert tone="info">{t('competition.engine.bracket.layout.awaitingInfo')}</Alert>
        <BracketView bracket={bracket} />
      </div>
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
          <div className="row">
            <Button icon="edit" onClick={() => setEditing(true)}>
              {t('competition.engine.bracket.layout.editLayout')}
            </Button>
            <Button icon="chevronRight" onClick={() => setProgressing(true)}>
              {t('competition.engine.bracket.progressAction')}
            </Button>
          </div>
        )}
      </div>
      {bracket.warnings.map((w, i) => (
        <Alert key={i} tone="warning">
          {w.nodeCode}: {labels.warning(w.code)}
        </Alert>
      ))}
      <BracketView
        bracket={bracket}
        showSchedule
        actions={
          canManage
            ? (n) => (
                <>
                  {n.id && n.state !== 'Completed' && n.state !== 'Bye' && n.state !== 'Void' && (!n.matchId || n.matchStatus === 'Scheduled' || n.matchStatus === 'Postponed') && (
                    <Button size="sm" variant="ghost" icon="calendar" onClick={() => setScheduling(n)}>
                      {t('competition.engine.bracket.schedule.action')}
                    </Button>
                  )}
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
      <NodeScheduleModal node={scheduling} onClose={() => setScheduling(null)} />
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

/** Plans the start of a bracket match before its teams are known; the match created later takes this time. */
function NodeScheduleModal({ node, onClose }: { node: BracketNodeDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  const save = useCompetitionMutation(
    (body: { scheduledStartTime: string | null; reason: string | null }) => competitionApi.setNodeSchedule(node!.id!, body),
    [['matches']],
  );

  useEffect(() => {
    if (!node) return;
    setValue(utcIsoToLocalInput(node.scheduledStartTime));
    setReason('');
    setError(null);
  }, [node]);

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({ scheduledStartTime: localInputToUtcIso(value), reason: reason.trim() || null });
      toast.success(t('competition.engine.bracket.schedule.saved'));
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  const title = node ? (node.name ? `${node.code} · ${node.name}` : node.code) : '';
  return (
    <Modal
      open={!!node}
      title={t('competition.engine.bracket.schedule.title', { code: title })}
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
        {(node?.teamA || node?.teamB) && (
          <p className="subtle">
            <TeamCell team={node.teamA} size={16} /> · <TeamCell team={node.teamB} size={16} />
          </p>
        )}
        <Alert tone="info">
          {node?.matchId ? t('competition.engine.bracket.schedule.withMatch', { code: node.matchCode ?? '' }) : t('competition.engine.bracket.schedule.intro')}
        </Alert>
        <DateTimePicker label={t('competition.engine.bracket.schedule.time')} optional value={value} onChange={setValue} />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          optional
          onChange={(e) => setReason(e.target.value)}
        />
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}
