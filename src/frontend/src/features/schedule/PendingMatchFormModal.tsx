import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, DateTimePicker, ErrorAlert, Input, Modal, Select, TextArea } from '@/components/ui';
import type { BracketFeedRef, BracketSidePriority, PendingBracketMatchDto, TeamRef } from '@/features/competition/types';
import { localInputToUtcIso, useMatchLabels, utcIsoToLocalInput, type MatchTeamSlot } from '@/features/matches';
import { useSeasons, useTournaments } from '@/features/tournaments/api';

interface Props {
  /** null = closed. */
  match: PendingBracketMatchDto | null;
  onClose: () => void;
  onSubmit: (scheduledStartTime: string | null, reason: string | null, sidePriority: BracketSidePriority) => Promise<unknown>;
}

/**
 * Edit a bracket match that is still waiting for its teams (ADR-058), laid out like the match form: only the planned
 * time, the side-selection privilege (by slot: Team A / Team B) and the reason can change; teams, format and placement
 * come from the bracket and are shown read-only.
 */
export function PendingMatchFormModal({ match, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const [scheduledStart, setScheduledStart] = useState('');
  const [reason, setReason] = useState('');
  const [priorityTeam, setPriorityTeam] = useState<'' | MatchTeamSlot>('');
  const [priorityGames, setPriorityGames] = useState('2');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (match) {
      setScheduledStart(utcIsoToLocalInput(match.scheduledStartTime));
      setReason('');
      setPriorityTeam(match.sidePriorityTeam ?? '');
      setPriorityGames(String(match.sidePriorityGames ?? 2));
      setError(null);
    }
  }, [match]);

  const tournaments = useTournaments();
  const seasons = useSeasons(match?.tournamentId);
  const tournament = tournaments.data?.find((x) => x.id === match?.tournamentId);
  const season = seasons.data?.find((x) => x.id === match?.seasonId);

  const maxGames = match?.bestOf ?? 7;
  const gamesLabel = (n: number) => (n === 1 ? t('schedule.sidePriority.gamesOne') : t('schedule.sidePriority.gamesRange', { count: n }));
  const side = (team: TeamRef | null, source: BracketFeedRef | null) => {
    if (team) return team.shortName ?? team.code ?? '?';
    const from = source
      ? t(source.loser ? 'competition.engine.bracket.layout.fromLoser' : 'competition.engine.bracket.layout.fromWinner', { code: source.code })
      : null;
    return from ? `${t('competition.pending.tbd')} · ${from}` : t('competition.pending.tbd');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(localInputToUtcIso(scheduledStart), reason.trim() || null, {
        team: priorityTeam || null,
        games: priorityTeam ? Math.min(Number(priorityGames), maxGames) : null,
      });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={match !== null}
      title={t('schedule.form.editTitle', { code: match?.code })}
      onClose={onClose}
      busy={pending}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="pending-match-form" loading={pending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {match && (
        <form id="pending-match-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
          <ErrorAlert error={error} />
          <Alert tone="info">{t('competition.pending.editHint')}</Alert>

          <h3 className="schedule-form__section">{t('schedule.form.sectionTeams')}</h3>
          <div className="form-row">
            <Input label={t('schedule.form.tournament')} disabled value={tournament ? `${tournament.code} — ${tournament.name}` : ''} />
            <Input label={t('schedule.form.season')} disabled value={season ? `${season.code} — ${season.name}` : ''} />
          </div>
          <div className="form-row">
            <Input label={t('schedule.form.teamA')} disabled value={side(match.teamA, match.sourceA)} />
            <Input label={t('schedule.form.teamB')} disabled value={side(match.teamB, match.sourceB)} />
          </div>
          <div className="form-row">
            <Input label={t('schedule.form.bestOf')} disabled value={match.bestOf ? labels.bestOfLong(match.bestOf) : '—'} />
            <Input label={t('schedule.form.kind')} disabled value={labels.matchKind('Regular')} />
          </div>
          <div className="form-row">
            <Select
              label={t('schedule.sidePriority.label')}
              optional
              value={priorityTeam}
              onChange={(e) => setPriorityTeam(e.target.value as '' | MatchTeamSlot)}
              options={[
                { value: '', label: t('schedule.sidePriority.none') },
                { value: 'TeamA', label: `${t('schedule.form.teamA')} · ${side(match.teamA, match.sourceA)}` },
                { value: 'TeamB', label: `${t('schedule.form.teamB')} · ${side(match.teamB, match.sourceB)}` },
              ]}
              hint={t('schedule.sidePriority.hint')}
            />
            <Select
              label={t('schedule.sidePriority.games')}
              value={String(Math.min(Number(priorityGames), maxGames))}
              disabled={!priorityTeam}
              onChange={(e) => setPriorityGames(e.target.value)}
              options={Array.from({ length: maxGames }, (_, i) => ({ value: String(i + 1), label: gamesLabel(i + 1) }))}
            />
          </div>

          <h3 className="schedule-form__section">{t('schedule.form.sectionPlacement')}</h3>
          <div className="form-row">
            <Input label={t('schedule.form.stage')} disabled value={match.stageName} />
            <Input label={t('schedule.form.bracketPosition')} disabled value={match.name ? `${match.code} · ${match.name}` : match.code} />
          </div>
          <div className="form-row">
            <DateTimePicker
              label={t('schedule.form.scheduledStart')}
              optional
              value={scheduledStart}
              onChange={setScheduledStart}
              hint={t('competition.engine.bracket.schedule.hint')}
            />
          </div>

          <TextArea
            label={t('schedule.form.reason')}
            optional
            rows={2}
            maxLength={1000}
            value={reason}
            hint={t('schedule.form.reasonHint')}
            onChange={(e) => setReason(e.target.value)}
          />
        </form>
      )}
    </Modal>
  );
}
