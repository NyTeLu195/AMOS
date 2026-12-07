import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  BadgeList,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorAlert,
  Input,
  Modal,
  Select,
  TextArea,
  useToast,
  type Column,
} from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { asUtc, orNull, PlayerPicker } from '@/features/teams/components/shared';
import { useTeamLabels } from '@/features/teams/labels';
import { ROSTER_MEMBER_TYPES, type RosterMemberType } from '@/features/teams/types';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentsApi, useRoster, useSeasonTeams } from '../api';
import type { RosterEntryDto, SeasonTeamDto } from '../types';

/**
 * Season roster (§12.1): no member limit, no automatic lock, removal keeps history. Only eligible,
 * non-suspended members can be put in a Starting Lineup (5 players).
 */
export function RosterTab({ seasonId }: { seasonId: string }) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.RostersManage);
  const [teamId, setTeamId] = useState('');
  const [includeRemoved, setIncludeRemoved] = useState(false);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RosterEntryDto | null>(null);
  const [removing, setRemoving] = useState<RosterEntryDto | null>(null);

  const teams = useSeasonTeams(seasonId);
  const roster = useRoster(seasonId, teamId || undefined, includeRemoved);
  const teamMap = useMemo(() => new Map((teams.data ?? []).map((x) => [x.teamId, x])), [teams.data]);

  const roots = [['tournaments', 'roster', seasonId], ['tournaments', 'player-rosters']];
  const add = useInvalidatingMutation((body: Parameters<typeof tournamentsApi.addRoster>[1]) => tournamentsApi.addRoster(seasonId, body), roots);
  const update = useInvalidatingMutation(
    ({ id, body }: { id: string; body: Parameters<typeof tournamentsApi.updateRoster>[2] }) => tournamentsApi.updateRoster(seasonId, id, body),
    roots,
  );
  const remove = useInvalidatingMutation(({ id, reason }: { id: string; reason: string }) => tournamentsApi.removeRoster(seasonId, id, reason), roots);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return roster.data
      ?.filter((r) => !s || r.inGameName.toLowerCase().includes(s) || r.fullName.toLowerCase().includes(s))
      .sort((a, b) => (teamMap.get(a.teamId)?.seed ?? 999) - (teamMap.get(b.teamId)?.seed ?? 999) || (teamMap.get(a.teamId)?.shortName ?? '').localeCompare(teamMap.get(b.teamId)?.shortName ?? ''));
  }, [roster.data, search, teamMap]);

  const columns: Column<RosterEntryDto>[] = [
    {
      key: 'player',
      header: t('teams.fields.player'),
      sortValue: (r) => r.inGameName,
      render: (r) => (
        <>
          <Link to={`/teams/players/${r.playerId}`} className="strong">
            {r.inGameName}
          </Link>
          <div className="table__cell-sub">{r.fullName}</div>
        </>
      ),
    },
    {
      key: 'team',
      header: t('tournaments.teams.team'),
      sortValue: (r) => teamMap.get(r.teamId)?.shortName,
      render: (r) => <Link to={`/teams/${r.teamId}`}>{teamMap.get(r.teamId)?.shortName ?? '—'}</Link>,
    },
    { key: 'type', header: t('teams.fields.memberType'), sortValue: (r) => labels.memberType(r.memberType), render: (r) => labels.memberType(r.memberType) },
    { key: 'position', header: t('teams.fields.primaryPosition'), sortValue: (r) => labels.position(r.primaryPosition), render: (r) => labels.position(r.primaryPosition) },
    {
      key: 'state',
      header: t('tournaments.roster.eligibility'),
      sortValue: (r) => `${r.removedAt ? t('teams.players.rosterRemoved') : r.isEligible ? t('teams.players.eligible') : t('teams.players.ineligible')}${r.isSuspended ? ` ${t('teams.players.suspended')}` : ''}`,
      render: (r) => (
        <div className="stack-xs">
          <BadgeList>
            {r.removedAt ? (
              <Badge tone="neutral">{t('teams.players.rosterRemoved')}</Badge>
            ) : r.isEligible ? (
              <Badge tone="success" dot>
                {t('teams.players.eligible')}
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                {t('teams.players.ineligible')}
              </Badge>
            )}
            {r.isSuspended && (
              <Badge tone="danger" title={t('tournaments.roster.suspendedHint')}>
                {t('teams.players.suspended')}
              </Badge>
            )}
          </BadgeList>
          {r.eligibilityNote && <span className="table__cell-sub">{r.eligibilityNote}</span>}
          {r.removedAt && (
            <span className="table__cell-sub">
              {fmt.dateTime(asUtc(r.removedAt))}
              {r.removedReason ? ` · ${r.removedReason}` : ''}
            </span>
          )}
        </div>
      ),
    },
    { key: 'added', header: t('tournaments.roster.addedAt'), className: 'nowrap', sortValue: (r) => r.addedAt, render: (r) => fmt.dateTime(asUtc(r.addedAt)) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (r) =>
        canManage &&
        !r.removedAt && (
          <div className="row">
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(r)}>
              {t('common.edit')}
            </Button>
            <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setRemoving(r)}>
              {t('tournaments.common.remove')}
            </Button>
          </div>
        ),
    },
  ];

  const activeRows = roster.data?.filter((r) => !r.removedAt) ?? [];
  const eligibleCount = activeRows.filter((r) => r.isEligible && !r.isSuspended).length;

  return (
    <Card
      flush
      title={t('tournaments.season.tabs.roster')}
      subtitle={t('tournaments.roster.subtitle')}
      actions={
        canManage && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding(true)} disabled={!teams.data?.length}>
            {t('tournaments.roster.add')}
          </Button>
        )
      }
    >
      <div className="toolbar">
        <div className="toolbar__search">
          <Input type="search" label={t('common.search')} placeholder={t('tournaments.roster.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select
          label={t('tournaments.teams.team')}
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          options={[{ value: '', label: t('teams.players.allTeams') }, ...(teams.data ?? []).map((x) => ({ value: x.teamId, label: `${x.shortName} · ${x.fullName}` }))]}
        />
        <Checkbox label={t('tournaments.roster.includeRemoved')} checked={includeRemoved} onChange={(e) => setIncludeRemoved(e.target.checked)} />
        <div className="grow" />
        {teamId && roster.data && (
          <Badge tone={eligibleCount >= 5 ? 'success' : 'warning'}>{t('tournaments.roster.eligibleCount', { count: eligibleCount })}</Badge>
        )}
        <Button icon="refresh" onClick={() => void roster.refetch()} loading={roster.isFetching && !roster.isLoading}>
          {t('common.refresh')}
        </Button>
      </div>
      {teams.data?.length === 0 && (
        <div className="card-pad">
          <Alert tone="info">{t('tournaments.roster.noTeams')}</Alert>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={roster.isLoading}
        error={roster.error}
        onRetry={() => void roster.refetch()}
        rowClassName={(r) => (r.removedAt ? 'row--muted' : undefined)}
        empty={<EmptyState icon="clipboard" title={t('tournaments.roster.empty')} />}
      />

      <RosterAddModal
        open={adding}
        teams={teams.data ?? []}
        defaultTeamId={teamId}
        excludePlayerIds={roster.data?.filter((r) => !r.removedAt).map((r) => r.playerId) ?? []}
        onClose={() => setAdding(false)}
        onSubmit={async (body) => {
          const r = await add.mutateAsync(body);
          toast.success(t('tournaments.roster.added', { name: r.inGameName }));
        }}
      />
      <RosterEditModal
        entry={editing}
        onClose={() => setEditing(null)}
        onSubmit={async (body) => {
          if (!editing) return;
          await update.mutateAsync({ id: editing.id, body });
          toast.success(t('tournaments.roster.updated', { name: editing.inGameName }));
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={t('tournaments.roster.removeTitle', { name: removing?.inGameName })}
        message={t('tournaments.roster.removeMessage')}
        confirmLabel={t('tournaments.common.remove')}
        onClose={() => setRemoving(null)}
        onConfirm={async (reason) => {
          if (!removing) return;
          await remove.mutateAsync({ id: removing.id, reason });
          toast.success(t('tournaments.roster.removed', { name: removing.inGameName }));
        }}
      />
    </Card>
  );
}

function memberTypeOptions(t: (k: string) => string, label: (s: string) => string) {
  return [{ value: '', label: t('teams.common.notSet') }, ...ROSTER_MEMBER_TYPES.map((m) => ({ value: m, label: label(m) }))];
}

function RosterAddModal({
  open,
  teams,
  defaultTeamId,
  excludePlayerIds,
  onClose,
  onSubmit,
}: {
  open: boolean;
  teams: SeasonTeamDto[];
  defaultTeamId: string;
  excludePlayerIds: string[];
  onClose: () => void;
  onSubmit: (body: { teamId: string; playerId: string; memberType: RosterMemberType | null }) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const [teamId, setTeamId] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [memberType, setMemberType] = useState('');
  const [onlyCurrent, setOnlyCurrent] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setTeamId(defaultTeamId || teams[0]?.teamId || '');
      setPlayerId('');
      setMemberType('Player');
      setOnlyCurrent(true);
      setSubmitted(false);
      setError(null);
    }
  }, [open, defaultTeamId, teams]);

  const errors = { teamId: !teamId ? t('validation.required') : undefined, playerId: !playerId ? t('validation.required') : undefined };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({ teamId, playerId, memberType: (memberType || null) as RosterMemberType | null });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      busy={pending}
      title={t('tournaments.roster.addTitle')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="roster-add-form" loading={pending}>
            {t('tournaments.roster.add')}
          </Button>
        </>
      }
    >
      <form id="roster-add-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-row">
          <Select
            label={t('tournaments.teams.team')}
            value={teamId}
            onChange={(e) => {
              setTeamId(e.target.value);
              setPlayerId('');
            }}
            options={teams.map((x) => ({ value: x.teamId, label: `${x.shortName} · ${x.fullName}` }))}
            error={submitted ? errors.teamId : undefined}
          />
          <Select label={t('teams.fields.memberType')} value={memberType} optional onChange={(e) => setMemberType(e.target.value)} options={memberTypeOptions(t, labels.memberType)} />
        </div>
        <Checkbox label={t('tournaments.roster.onlyCurrentTeam')} checked={onlyCurrent} onChange={(e) => setOnlyCurrent(e.target.checked)} />
        <PlayerPicker
          key={`${teamId}-${onlyCurrent}`}
          label={t('teams.fields.player')}
          value={playerId}
          onChange={setPlayerId}
          teamId={onlyCurrent ? teamId : undefined}
          excludeIds={excludePlayerIds}
          error={submitted ? errors.playerId : undefined}
          hint={t('tournaments.roster.pickerHint')}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

function RosterEditModal({
  entry,
  onClose,
  onSubmit,
}: {
  entry: RosterEntryDto | null;
  onClose: () => void;
  onSubmit: (body: { memberType: RosterMemberType | null; isEligible: boolean; eligibilityNote: string | null; reason: string }) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const [memberType, setMemberType] = useState('');
  const [isEligible, setIsEligible] = useState(true);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (entry) {
      setMemberType(entry.memberType ?? '');
      setIsEligible(entry.isEligible);
      setNote(entry.eligibilityNote ?? '');
      setReason('');
      setSubmitted(false);
      setError(null);
    }
  }, [entry]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!reason.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({ memberType: (memberType || null) as RosterMemberType | null, isEligible, eligibilityNote: orNull(note), reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={entry !== null}
      busy={pending}
      title={t('tournaments.roster.editTitle', { name: entry?.inGameName })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="roster-edit-form" loading={pending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="roster-edit-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <Select label={t('teams.fields.memberType')} value={memberType} optional onChange={(e) => setMemberType(e.target.value)} options={memberTypeOptions(t, labels.memberType)} />
        <Checkbox label={t('tournaments.roster.eligibleToPlay')} checked={isEligible} onChange={(e) => setIsEligible(e.target.checked)} />
        {entry?.isSuspended && <Alert tone="warning">{t('tournaments.roster.suspendedHint')}</Alert>}
        <TextArea label={t('tournaments.roster.eligibilityNote')} optional rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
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
