import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Modal, Select, TextArea } from '@/components/ui';
import { competitionApi } from '../api';
import { teamLabel } from '../labels';
import type { StandingRowDto, StandingsTableDto } from '../types';

/** Teams of a table grouped by unresolved tie (tieGroup). */
export function pendingTieGroups(table: StandingsTableDto | undefined): Map<number, StandingRowDto[]> {
  const groups = new Map<number, StandingRowDto[]>();
  for (const r of table?.rows ?? []) {
    if (!r.isPendingTieBreak || r.tieGroup === null) continue;
    groups.set(r.tieGroup, [...(groups.get(r.tieGroup) ?? []), r]);
  }
  return groups;
}

/**
 * Manual creation of a TieBreak match between two teams of the same pending tie (§33.1, Matches.CreateTieBreak).
 * Tie-break matches are never created automatically.
 */
export function TieBreakModal({
  open,
  table,
  onClose,
  onCreated,
}: {
  open: boolean;
  table: StandingsTableDto;
  onClose: () => void;
  onCreated: (matchId: string) => void;
}) {
  const { t } = useTranslation();
  const groups = useMemo(() => pendingTieGroups(table), [table]);
  const groupIds = [...groups.keys()].sort((a, b) => a - b);
  const [group, setGroup] = useState<string>('');
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [bestOf, setBestOf] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    const first = groupIds[0];
    const members = first !== undefined ? groups.get(first) ?? [] : [];
    setGroup(first !== undefined ? String(first) : '');
    setTeamA(members[0]?.teamId ?? '');
    setTeamB(members[1]?.teamId ?? '');
    setBestOf('');
    setReason('');
    setTouched(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const members = group ? groups.get(Number(group)) ?? [] : [];
  const teamOptions = [{ value: '', label: t('competition.scope.choose') }, ...members.map((r) => ({ value: r.teamId, label: teamLabel(r.team) }))];
  const reasonMissing = reason.trim().length === 0;
  const same = !!teamA && teamA === teamB;

  const submit = async () => {
    setTouched(true);
    if (reasonMissing || !teamA || !teamB || same) return;
    setBusy(true);
    setError(null);
    try {
      const r = await competitionApi.createTieBreakMatch(table.id!, {
        teamAId: teamA,
        teamBId: teamB,
        bestOf: bestOf ? Number(bestOf) : null,
        reason: reason.trim(),
      });
      onCreated(r.matchId);
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('competition.tieBreak.title')}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={groupIds.length === 0} onClick={() => void submit()}>
            {t('competition.tieBreak.create')}
          </Button>
        </>
      }
    >
      <div className="form">
        <p className="muted">{t('competition.tieBreak.intro')}</p>
        {groupIds.length === 0 ? (
          <Alert tone="info">{t('competition.tieBreak.noPending')}</Alert>
        ) : (
          <>
            <Select
              label={t('competition.tieBreak.group')}
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                const m = groups.get(Number(e.target.value)) ?? [];
                setTeamA(m[0]?.teamId ?? '');
                setTeamB(m[1]?.teamId ?? '');
              }}
              options={groupIds.map((g) => ({
                value: String(g),
                label: t('competition.tieBreak.groupOption', {
                  group: g,
                  teams: (groups.get(g) ?? []).map((r) => teamLabel(r.team)).join(', '),
                }),
              }))}
            />
            <div className="form-row">
              <Select label={t('competition.tieBreak.teamA')} value={teamA} onChange={(e) => setTeamA(e.target.value)} options={teamOptions} />
              <Select
                label={t('competition.tieBreak.teamB')}
                value={teamB}
                onChange={(e) => setTeamB(e.target.value)}
                options={teamOptions}
                error={touched && same ? t('errors.COMPETITION_PAIRING_TEAMS_MUST_DIFFER') : undefined}
              />
            </div>
            <Select
              label={t('competition.tieBreak.bestOf')}
              value={bestOf}
              onChange={(e) => setBestOf(e.target.value)}
              options={[
                { value: '', label: t('competition.tieBreak.bestOfDefault') },
                ...[1, 3, 5, 7].map((n) => ({ value: String(n), label: t('competition.tieBreak.bestOfN', { n }) })),
              ]}
            />
          </>
        )}
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          required
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}
