import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorAlert, Input, Modal, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { EntityImage, TeamPicker } from '@/features/teams/components/shared';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useRoster, useSeasonTeams } from '../api';
import type { SeasonTeamDto } from '../types';

/** Participating teams of a season with optional manual seeds (§6.2, §8). */
export function SeasonTeamsTab({ seasonId }: { seasonId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  const [adding, setAdding] = useState(false);
  const [seeding, setSeeding] = useState<SeasonTeamDto | null>(null);
  const [removing, setRemoving] = useState<SeasonTeamDto | null>(null);

  const teams = useSeasonTeams(seasonId);
  const roster = useRoster(seasonId, undefined, true);
  const counts = useMemo(() => {
    const m = new Map<string, { active: number; total: number }>();
    for (const r of roster.data ?? []) {
      const c = m.get(r.teamId) ?? { active: 0, total: 0 };
      c.total++;
      if (!r.removedAt) c.active++;
      m.set(r.teamId, c);
    }
    return m;
  }, [roster.data]);

  const roots = [tournamentKeys.seasonTeams(seasonId), ['tournaments', 'groups'], ['teams', 'history']];
  const add = useInvalidatingMutation(({ teamId, seed }: { teamId: string; seed: number | null }) => tournamentsApi.addSeasonTeam(seasonId, teamId, seed), roots);
  const setSeed = useInvalidatingMutation(({ teamId, seed }: { teamId: string; seed: number | null }) => tournamentsApi.setSeed(seasonId, teamId, seed), roots);
  const remove = useInvalidatingMutation(({ teamId, reason }: { teamId: string; reason: string }) => tournamentsApi.removeSeasonTeam(seasonId, teamId, reason), roots);

  const columns: Column<SeasonTeamDto>[] = [
    {
      key: 'seed',
      header: t('tournaments.teams.seed'),
      width: 80,
      render: (x) => (x.seed !== null ? <span className="mono">#{x.seed}</span> : <span className="muted">—</span>),
    },
    {
      key: 'team',
      header: t('tournaments.teams.team'),
      sortValue: (x) => x.shortName,
      render: (x) => (
        <div className="entity-cell">
          <EntityImage path={x.logoPath} alt={x.shortName} />
          <div>
            <Link to={`/teams/${x.teamId}`} className="strong">
              {x.shortName}
            </Link>
            <div className="table__cell-sub">{x.fullName}</div>
          </div>
        </div>
      ),
    },
    { key: 'code', header: t('tournaments.fields.code'), render: (x) => <span className="mono">{x.code}</span> },
    {
      key: 'roster',
      header: t('tournaments.teams.rosterSize'),
      sortValue: (x) => counts.get(x.teamId)?.active ?? 0,
      render: (x) => {
        const c = counts.get(x.teamId);
        if (!c) return <Badge tone="warning">{t('tournaments.teams.noRoster')}</Badge>;
        return <Badge tone={c.active >= 5 ? 'success' : 'warning'}>{t('tournaments.teams.rosterCount', { count: c.active })}</Badge>;
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (x) =>
        canManage && (
          <div className="row">
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setSeeding(x)}>
              {t('tournaments.teams.editSeed')}
            </Button>
            <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setRemoving(x)}>
              {t('tournaments.common.remove')}
            </Button>
          </div>
        ),
    },
  ];

  return (
    <Card
      flush
      title={t('tournaments.season.tabs.teams')}
      subtitle={t('tournaments.teams.subtitle')}
      actions={
        canManage && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding(true)}>
            {t('tournaments.teams.add')}
          </Button>
        )
      }
    >
      <DataTable
        columns={columns}
        rows={teams.data}
        rowKey={(x) => x.teamId}
        loading={teams.isLoading}
        error={teams.error}
        onRetry={() => void teams.refetch()}
        empty={<EmptyState icon="users" title={t('tournaments.teams.empty')} />}
      />
      <SeasonTeamModal
        mode={adding ? 'add' : seeding ? 'seed' : null}
        team={seeding}
        excludeIds={teams.data?.map((x) => x.teamId) ?? []}
        onClose={() => {
          setAdding(false);
          setSeeding(null);
        }}
        onSubmit={async (teamId, seed) => {
          if (seeding) {
            await setSeed.mutateAsync({ teamId, seed });
            toast.success(t('tournaments.teams.seedSaved', { name: seeding.shortName }));
          } else {
            await add.mutateAsync({ teamId, seed });
            toast.success(t('tournaments.teams.added'));
          }
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={t('tournaments.teams.removeTitle', { name: removing?.shortName })}
        message={t('tournaments.teams.removeMessage')}
        confirmLabel={t('tournaments.common.remove')}
        onClose={() => setRemoving(null)}
        onConfirm={async (reason) => {
          if (!removing) return;
          await remove.mutateAsync({ teamId: removing.teamId, reason });
          toast.success(t('tournaments.teams.removed', { name: removing.shortName }));
        }}
      />
    </Card>
  );
}

function SeasonTeamModal({
  mode,
  team,
  excludeIds,
  onClose,
  onSubmit,
}: {
  mode: 'add' | 'seed' | null;
  team: SeasonTeamDto | null;
  excludeIds: string[];
  onClose: () => void;
  onSubmit: (teamId: string, seed: number | null) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [teamId, setTeamId] = useState('');
  const [seed, setSeedValue] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (mode) {
      setTeamId(team?.teamId ?? '');
      setSeedValue(team?.seed !== null && team?.seed !== undefined ? String(team.seed) : '');
      setSubmitted(false);
      setError(null);
    }
  }, [mode, team]);

  const seedNum = seed.trim() === '' ? null : Number(seed);
  const errors = {
    teamId: !teamId ? t('validation.required') : undefined,
    seed: seedNum !== null && (!Number.isInteger(seedNum) || seedNum < 1) ? t('tournaments.validation.positiveInteger') : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(teamId, seedNum);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={mode !== null}
      busy={pending}
      title={mode === 'seed' ? t('tournaments.teams.seedTitle', { name: team?.shortName }) : t('tournaments.teams.addTitle')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="season-team-form" loading={pending}>
            {mode === 'seed' ? t('common.save') : t('tournaments.teams.add')}
          </Button>
        </>
      }
    >
      <form id="season-team-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        {mode === 'add' && (
          <TeamPicker label={t('tournaments.teams.team')} value={teamId} onChange={setTeamId} excludeIds={excludeIds} error={submitted ? errors.teamId : undefined} />
        )}
        <Input
          type="number"
          min={1}
          label={t('tournaments.teams.seed')}
          optional
          value={seed}
          onChange={(e) => setSeedValue(e.target.value)}
          hint={t('tournaments.teams.seedHint')}
          error={submitted ? errors.seed : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
