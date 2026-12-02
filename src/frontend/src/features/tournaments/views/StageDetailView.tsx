import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorAlert,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  Tabs,
  TextArea,
  useToast,
} from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { stageKind } from '@/features/competition/overview/model';
import { StageOverview } from '@/features/competition/overview/SeasonOverview';
import { EntityImage } from '@/features/teams/components/shared';
import { ApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useEffectiveSettings, useGroups, useSeason, useSeasonTeams, useStages, useTournament } from '../api';
import { GroupFormModal, StageFormModal } from '../components/forms';
import { useTournamentLabels } from '../labels';
import type { GroupDto, GroupRequest, SeasonTeamDto, StageRequest } from '../types';
import { SettingsLevelPanel } from './SettingsLevelPanel';

type Tab = 'overview' | 'groups' | 'settings';

export function StageDetailView() {
  const { tournamentId = '', seasonId = '', stageId = '' } = useParams();
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  const [params, setParams] = useSearchParams();
  const canViewStandings = hasPermission(Permissions.StandingsView);
  const canRunEngine = hasPermission(Permissions.CompetitionManage);
  const [editing, setEditing] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [editingGroup, setEditingGroup] = useState<GroupDto | null>(null);

  const tournament = useTournament(tournamentId);
  const season = useSeason(seasonId);
  const stages = useStages(seasonId);
  const groups = useGroups(stageId);
  const seasonTeams = useSeasonTeams(seasonId);

  const stage = stages.data?.find((s) => s.id === stageId);
  const teamMap = useMemo(() => new Map((seasonTeams.data ?? []).map((x) => [x.teamId, x])), [seasonTeams.data]);

  const update = useInvalidatingMutation((body: StageRequest) => tournamentsApi.updateStage(stageId, body), [tournamentKeys.stages(seasonId)]);
  const saveSettings = useInvalidatingMutation(
    ({ settings, reason }: { settings: Parameters<typeof tournamentsApi.updateStageSettings>[1]; reason: string }) =>
      tournamentsApi.updateStageSettings(stageId, settings, reason),
    [tournamentKeys.stages(seasonId), ['tournaments', 'effective', seasonId]],
  );
  const createGroup = useInvalidatingMutation((body: GroupRequest) => tournamentsApi.createGroup(stageId, body), [tournamentKeys.groups(stageId)]);
  const setGroupTeams = useInvalidatingMutation(
    ({ groupId, teamIds, reason }: { groupId: string; teamIds: string[]; reason: string }) => tournamentsApi.setGroupTeams(groupId, teamIds, reason),
    [tournamentKeys.groups(stageId)],
  );

  // Manual groups only make sense for group / round-robin (or untyped) stages; Swiss pairs by record and a bracket
  // seeds its own slots. A Swiss / bracket stage still shows groups that already exist.
  const kind = stageKind(stage?.type);
  const showGroups = kind === 'groups' || kind === 'rounds' || (groups.data?.length ?? 0) > 0;
  const tabIds: Tab[] = [...(canViewStandings ? (['overview'] as const) : []), ...(showGroups ? (['groups'] as const) : []), 'settings'];
  const requestedTab = params.get('tab') as Tab | null;
  const tab: Tab = requestedTab && tabIds.includes(requestedTab) ? requestedTab : tabIds[0]!;
  const scopeQuery = `tournament=${tournamentId}&season=${seasonId}&stage=${stageId}`;
  const seasonEffective = useEffectiveSettings(seasonId, undefined, tab === 'settings');
  const stageEffective = useEffectiveSettings(seasonId, stageId, tab === 'settings');
  const engineTool = kind === 'swiss' ? 'swiss' : kind === 'bracket' ? 'bracket' : kind === 'groups' ? 'roundRobin' : null;

  if (stages.isLoading) return <LoadingState />;
  if (stages.error) return <ErrorState error={stages.error} onRetry={() => void stages.refetch()} />;
  if (!stage) return <ErrorState error={new ApiError(404, 'STAGE_NOT_FOUND')} />;

  const assigned = new Set((groups.data ?? []).flatMap((g) => g.teamIds));
  const unassigned = (seasonTeams.data ?? []).filter((x) => !assigned.has(x.teamId));
  const nextOrder = (groups.data?.reduce((m, g) => Math.max(m, g.order), 0) ?? 0) + 1;

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/tournaments">{t('nav.tournaments')}</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/tournaments/${tournamentId}?tab=seasons`}>{tournament.data?.name ?? '…'}</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/tournaments/${tournamentId}/seasons/${seasonId}?tab=stages`}>{season.data?.name ?? '…'}</Link>
        <span aria-hidden="true">/</span>
        <span>{stage.name}</span>
      </div>
      <PageHeader
        title={stage.name}
        subtitle={
          <span className="row">
            <Badge tone="info">{labels.stageType(stage.type)}</Badge>
            <span className="subtle">{t('tournaments.stages.orderN', { order: stage.order })}</span>
            {stage.isDefault && <Badge>{t('tournaments.stages.default')}</Badge>}
          </span>
        }
        actions={
          canManage && (
            <Button icon="edit" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
          )
        }
      />
      <Tabs
        items={tabIds.map((id) => ({ id, label: t(`tournaments.stages.tabs.${id}`) }))}
        value={tab}
        onChange={(id) => setParams(id === tabIds[0] ? {} : { tab: id }, { replace: true })}
      />

      {tab === 'overview' && (
        <div className="stack">
          <div className="row">
            {canRunEngine && engineTool && (
              <Link className="btn btn--primary btn--sm" to={`/competition?${scopeQuery}&tool=${engineTool}`}>
                {t(`tournaments.stages.engine.${engineTool}`)}
              </Link>
            )}
            <Link className="btn btn--secondary btn--sm" to={`/standings?${scopeQuery}`}>
              {t('tournaments.stages.engine.standings')}
            </Link>
          </div>
          <StageOverview seasonId={seasonId} stageId={stageId} />
        </div>
      )}

      {tab === 'groups' && (
        <Card
          title={t('tournaments.stages.tabs.groups')}
          subtitle={t('tournaments.groups.subtitle')}
          actions={
            canManage && (
              <Button size="sm" variant="primary" icon="plus" onClick={() => setCreatingGroup(true)}>
                {t('tournaments.groups.create')}
              </Button>
            )
          }
        >
          {groups.isLoading ? (
            <LoadingState />
          ) : groups.error ? (
            <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />
          ) : !groups.data?.length ? (
            <EmptyState icon="users" title={t('tournaments.groups.empty')} description={t('tournaments.groups.emptyHint')} />
          ) : (
            <div className="stack">
              <div className="group-grid">
                {groups.data.map((g) => (
                  <section key={g.id} className="group-card">
                    <header className="row-between">
                      <h3 className="group-card__title">{g.name}</h3>
                      {canManage && (
                        <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditingGroup(g)}>
                          {t('tournaments.groups.editTeams')}
                        </Button>
                      )}
                    </header>
                    {g.teamIds.length === 0 ? (
                      <div className="muted">{t('tournaments.groups.noTeams')}</div>
                    ) : (
                      <ol className="group-card__teams">
                        {g.teamIds.map((id) => {
                          const tm = teamMap.get(id);
                          return (
                            <li key={id} className="entity-cell">
                              <EntityImage path={tm?.logoPath} alt={tm?.shortName ?? ''} size={22} />
                              <Link to={`/teams/${id}`}>{tm ? `${tm.shortName} · ${tm.fullName}` : id}</Link>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </section>
                ))}
              </div>
              {unassigned.length > 0 && (
                <Alert tone="info">{t('tournaments.groups.unassigned', { count: unassigned.length, teams: unassigned.map((x) => x.shortName).join(', ') })}</Alert>
              )}
            </div>
          )}
        </Card>
      )}

      {tab === 'settings' && (
        <SettingsLevelPanel
          level="stage"
          saved={stage.settings}
          inherited={seasonEffective}
          effective={stageEffective}
          canEdit={canManage}
          onSave={(settings, reason) => saveSettings.mutateAsync({ settings, reason })}
        />
      )}

      <StageFormModal
        open={editing}
        stage={stage}
        nextOrder={stage.order}
        onClose={() => setEditing(false)}
        onSubmit={async (body) => {
          await update.mutateAsync(body);
          toast.success(t('tournaments.stages.updated', { name: body.name }));
        }}
      />
      <GroupFormModal
        open={creatingGroup}
        nextOrder={nextOrder}
        onClose={() => setCreatingGroup(false)}
        onSubmit={async (body) => {
          const g = await createGroup.mutateAsync(body);
          toast.success(t('tournaments.groups.created', { name: g.name }));
        }}
      />
      <GroupTeamsModal
        group={editingGroup}
        seasonTeams={seasonTeams.data ?? []}
        otherGroups={(groups.data ?? []).filter((g) => g.id !== editingGroup?.id)}
        onClose={() => setEditingGroup(null)}
        onSubmit={async (teamIds, reason) => {
          if (!editingGroup) return;
          await setGroupTeams.mutateAsync({ groupId: editingGroup.id, teamIds, reason });
          toast.success(t('tournaments.groups.teamsSaved', { name: editingGroup.name }));
        }}
      />
    </div>
  );
}

/** Manual group assignment (§8): pick season teams; order = group seed. Reason is mandatory. */
function GroupTeamsModal({
  group,
  seasonTeams,
  otherGroups,
  onClose,
  onSubmit,
}: {
  group: GroupDto | null;
  seasonTeams: SeasonTeamDto[];
  otherGroups: GroupDto[];
  onClose: () => void;
  onSubmit: (teamIds: string[], reason: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (group) {
      setSelected([...group.teamIds]);
      setReason('');
      setSubmitted(false);
      setError(null);
    }
  }, [group]);

  const inOther = new Map(otherGroups.flatMap((g) => g.teamIds.map((id) => [id, g.name] as const)));
  const byId = new Map(seasonTeams.map((x) => [x.teamId, x]));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= selected.length) return;
    const next = [...selected];
    [next[i], next[j]] = [next[j], next[i]];
    setSelected(next);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!reason.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(selected, reason.trim());
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={group !== null}
      size="lg"
      busy={pending}
      title={t('tournaments.groups.editTitle', { name: group?.name })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="group-teams-form" loading={pending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="group-teams-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        {seasonTeams.length === 0 ? (
          <Alert tone="warning">{t('tournaments.groups.noSeasonTeams')}</Alert>
        ) : (
          <div className="grid-2">
            <div className="stack-sm">
              <div className="ms-subtitle">{t('tournaments.groups.seasonTeams')}</div>
              {seasonTeams.map((x) => (
                <Checkbox
                  key={x.teamId}
                  label={
                    <>
                      {x.shortName} · {x.fullName}
                      {inOther.has(x.teamId) && <span className="subtle"> ({t('tournaments.groups.inGroup', { name: inOther.get(x.teamId) })})</span>}
                    </>
                  }
                  checked={selected.includes(x.teamId)}
                  onChange={(e) => setSelected(e.target.checked ? [...selected, x.teamId] : selected.filter((id) => id !== x.teamId))}
                />
              ))}
            </div>
            <div className="stack-sm">
              <div className="ms-subtitle">{t('tournaments.groups.seedOrder')}</div>
              {selected.length === 0 && <span className="muted">{t('tournaments.groups.noTeams')}</span>}
              <ol className="ms-tb-list">
                {selected.map((id, i) => (
                  <li key={id}>
                    <span className="grow">{byId.get(id)?.shortName ?? id}</span>
                    <span className="row">
                      <Button size="sm" variant="ghost" iconOnly icon="chevronLeft" className="ms-rot" label={t('tournaments.common.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button
                        size="sm"
                        variant="ghost"
                        iconOnly
                        icon="chevronRight"
                        className="ms-rot"
                        label={t('tournaments.common.moveDown')}
                        disabled={i === selected.length - 1}
                        onClick={() => move(i, 1)}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
          error={submitted && !reason.trim() ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
