import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, DateTimePicker, ErrorAlert, Input, Modal, Select, TextArea, type SelectOption } from '@/components/ui';
import {
  BEST_OF_VALUES,
  MATCH_KINDS,
  localInputToUtcIso,
  useMatchLabels,
  utcIsoToLocalInput,
  type MatchKind,
  type MatchSummaryDto,
  type MatchTeamSlot,
  type ScheduleMatchRequest,
} from '@/features/matches';
import { useEffectiveSettings, useGroups, useReferees, useSeasons, useSeasonTeams, useStages, useTournaments } from '@/features/tournaments/api';
import { MatchSettingsEditor, hasErrors, normalizeOverride, validateOverride, type SettingsOverride } from '@/features/tournaments/settings/MatchSettingsEditor';
import { VenueSelect } from '@/features/venues/VenueSelect';

export interface MatchFormDefaults {
  tournamentId?: string;
  seasonId?: string;
}

interface Props {
  open: boolean;
  /** null = create. */
  match: MatchSummaryDto | null;
  defaults?: MatchFormDefaults;
  canSchedule: boolean;
  canCreateTieBreak: boolean;
  onClose: () => void;
  onSubmit: (request: ScheduleMatchRequest, reason: string | null) => Promise<unknown>;
}

interface FormValues {
  tournamentId: string;
  seasonId: string;
  teamAId: string;
  teamBId: string;
  /** '' = inherited. */
  bestOf: string;
  kind: MatchKind;
  stageId: string;
  groupId: string;
  round: string;
  matchOrder: string;
  scheduledStart: string;
  code: string;
  bracketPosition: string;
  assignedRefereeId: string;
  description: string;
  /** Per-match venue override; '' = inherited (season / stage / round). */
  venueId: string;
  /** '' = normal side-selection rules. */
  sidePriorityTeam: '' | MatchTeamSlot;
  sidePriorityGames: string;
  reason: string;
  overrideEnabled: boolean;
  settings: SettingsOverride;
}

function initial(match: MatchSummaryDto | null, defaults: MatchFormDefaults | undefined, defaultKind: MatchKind): FormValues {
  // Stored match-level override (unset fields are null): keep it as is so editing never drops it.
  const override = normalizeOverride(match?.settingsOverride as SettingsOverride | null | undefined);
  return {
    tournamentId: match?.tournamentId ?? defaults?.tournamentId ?? '',
    seasonId: match?.seasonId ?? defaults?.seasonId ?? '',
    teamAId: match?.teamAId ?? '',
    teamBId: match?.teamBId ?? '',
    bestOf: match ? String(match.bestOf) : '',
    kind: match?.kind ?? defaultKind,
    stageId: match?.stageId ?? '',
    groupId: match?.groupId ?? '',
    round: match?.round != null ? String(match.round) : '',
    matchOrder: match?.matchOrder != null ? String(match.matchOrder) : '',
    scheduledStart: utcIsoToLocalInput(match?.scheduledStartTime),
    code: '',
    bracketPosition: match?.bracketPosition ?? '',
    assignedRefereeId: match?.assignedRefereeId ?? '',
    description: match?.description ?? '',
    venueId: match?.venueId ?? '',
    sidePriorityTeam: match?.sidePriorityTeam ?? '',
    sidePriorityGames: String(match?.sidePriorityGames ?? 2),
    reason: '',
    overrideEnabled: override !== null,
    settings: override ?? {},
  };
}

const optionalInt = (raw: string): number | null | 'invalid' => {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 'invalid';
};

/** Create / edit a scheduled match (§9): season, teams, Best Of, placement, time, code, referee, match-level override. */
export function MatchFormModal({ open, match, defaults, canSchedule, canCreateTieBreak, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const creating = match === null;
  const kinds = useMemo(
    () => MATCH_KINDS.filter((k) => (k === 'TieBreak' ? canCreateTieBreak : canSchedule)),
    [canCreateTieBreak, canSchedule],
  );
  const defaultKind: MatchKind = kinds.includes('Regular') ? 'Regular' : (kinds[0] ?? 'Regular');

  const [values, setValues] = useState<FormValues>(() => initial(match, defaults, defaultKind));
  /** Edit: the inherited-Best-Of check below ran for this opening. */
  const [bestOfChecked, setBestOfChecked] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(match, defaults, defaultKind));
      setBestOfChecked(false);
      setSubmitted(false);
      setError(null);
    }
    // Reset only when the dialog opens or targets another match (defaults/kind are read at that moment).
  }, [open, match]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const tournaments = useTournaments();
  const seasons = useSeasons(values.tournamentId || undefined);
  const teams = useSeasonTeams(values.seasonId || undefined);
  const stages = useStages(values.seasonId || undefined);
  const groups = useGroups(values.stageId || undefined);
  const referees = useReferees(values.tournamentId || undefined);
  const effective = useEffectiveSettings(values.seasonId || undefined, values.stageId || undefined, open);

  // The summary only carries the effective Best Of (the match-level Best Of override is not returned). When it equals
  // the inherited value of the match's season/stage, keep "inherited" instead of pinning it as an explicit override.
  useEffect(() => {
    if (!open || !match || bestOfChecked || !effective.data) return;
    if (values.seasonId !== match.seasonId || (values.stageId || null) !== match.stageId) return;
    setBestOfChecked(true);
    if (values.bestOf === String(match.bestOf) && effective.data.bestOf === match.bestOf) set('bestOf', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, match, bestOfChecked, effective.data, values.seasonId, values.stageId]);

  // Side-selection privilege: games 1 … n, n up to the Best Of of the match (explicit, else inherited).
  const effectiveBo = values.bestOf ? Number(values.bestOf) : (effective.data?.bestOf ?? 7);
  const priorityGames = Number(values.sidePriorityGames);
  const round = optionalInt(values.round);
  const matchOrder = optionalInt(values.matchOrder);
  const settingsErrors = values.overrideEnabled && effective.data ? validateOverride(effective.data, values.settings) : {};
  const errors = {
    seasonId: !values.seasonId ? t('validation.required') : undefined,
    teamAId: !values.teamAId ? t('validation.required') : undefined,
    teamBId: !values.teamBId
      ? t('validation.required')
      : values.teamAId === values.teamBId
        ? t('schedule.form.teamsMustDiffer')
        : undefined,
    round: round === 'invalid' ? t('errors.VALIDATION_FIELD_INVALID', { field: t('schedule.form.round') }) : undefined,
    matchOrder: matchOrder === 'invalid' ? t('errors.VALIDATION_FIELD_INVALID', { field: t('schedule.form.matchOrder') }) : undefined,
    kind: values.kind === 'TieBreak' && !canCreateTieBreak ? t('schedule.form.tieBreakNotAllowed') : undefined,
    settings: hasErrors(settingsErrors) ? t('ui.states.validation') : undefined,
    sidePriorityGames: values.sidePriorityTeam && priorityGames > effectiveBo ? t('errors.MATCH_SIDE_PRIORITY_INVALID') : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);
  const show = (msg: string | undefined) => (submitted ? msg : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (invalid || pending) return;
    setPending(true);
    setError(null);
    try {
      const settings = values.overrideEnabled ? normalizeOverride(values.settings) : null;
      const request: ScheduleMatchRequest = {
        seasonId: values.seasonId,
        teamAId: values.teamAId,
        teamBId: values.teamBId,
        bestOf: values.bestOf ? Number(values.bestOf) : null,
        stageId: values.stageId || null,
        groupId: values.stageId && values.groupId ? values.groupId : null,
        round: round === 'invalid' ? null : round,
        scheduledStartTime: localInputToUtcIso(values.scheduledStart),
        matchOrder: matchOrder === 'invalid' ? null : matchOrder,
        code: values.code.trim() || null,
        bracketPosition: values.bracketPosition.trim() || null,
        assignedRefereeId: values.assignedRefereeId || null,
        description: values.description.trim() || null,
        kind: values.kind,
        settings,
        venueId: values.venueId || null,
        sidePriorityTeam: values.sidePriorityTeam || null,
        sidePriorityGames: values.sidePriorityTeam ? priorityGames : null,
      };
      await onSubmit(request, creating ? null : values.reason.trim() || null);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  const teamOptions: SelectOption[] = [
    { value: '', label: teams.isLoading ? t('schedule.form.loadingTeams') : t('schedule.form.selectTeam') },
    ...(teams.data ?? []).map((tm) => ({ value: tm.teamId, label: `${tm.shortName} — ${tm.fullName}` })),
  ];
  const inheritedBo = effective.data?.bestOf;
  const teamName = (id: string, fallback: string) => teams.data?.find((tm) => tm.teamId === id)?.shortName ?? fallback;
  const gamesLabel = (n: number) => (n === 1 ? t('schedule.sidePriority.gamesOne') : t('schedule.sidePriority.gamesRange', { count: n }));
  // Venue the match currently inherits (no override, placement unchanged in the form).
  const inheritedVenue =
    match && !match.venueId && !values.venueId && values.stageId === (match.stageId ?? '') && values.round === (match.round != null ? String(match.round) : '')
      ? match.venueName
      : null;

  return (
    <Modal
      open={open}
      title={creating ? t('schedule.form.createTitle') : t('schedule.form.editTitle', { code: match?.code })}
      onClose={onClose}
      busy={pending}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="match-form" loading={pending}>
            {creating ? t('common.create') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="match-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <ErrorAlert error={error} />
        {submitted && invalid && <Alert tone="danger">{t('ui.states.validation')}</Alert>}

        <h3 className="schedule-form__section">{t('schedule.form.sectionTeams')}</h3>
        <div className="form-row">
          <Select
            label={t('schedule.form.tournament')}
            value={values.tournamentId}
            disabled={!creating}
            onChange={(e) => setValues((v) => ({ ...v, tournamentId: e.target.value, seasonId: '', teamAId: '', teamBId: '', stageId: '', groupId: '', assignedRefereeId: '' }))}
            options={[
              { value: '', label: t('schedule.form.selectTournament') },
              ...(tournaments.data ?? []).map((x) => ({ value: x.id, label: `${x.code} — ${x.name}` })),
            ]}
          />
          <Select
            label={t('schedule.form.season')}
            value={values.seasonId}
            disabled={!creating || !values.tournamentId}
            onChange={(e) => setValues((v) => ({ ...v, seasonId: e.target.value, teamAId: '', teamBId: '', stageId: '', groupId: '' }))}
            options={[
              { value: '', label: t('schedule.form.selectSeason') },
              ...(seasons.data ?? []).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` })),
            ]}
            error={show(errors.seasonId)}
          />
        </div>
        {values.seasonId && teams.data && teams.data.length === 0 && <Alert tone="warning">{t('schedule.form.noTeams')}</Alert>}
        <div className="form-row">
          <Select
            label={t('schedule.form.teamA')}
            value={values.teamAId}
            disabled={!values.seasonId}
            onChange={(e) => set('teamAId', e.target.value)}
            options={teamOptions}
            error={show(errors.teamAId)}
          />
          <Select
            label={t('schedule.form.teamB')}
            value={values.teamBId}
            disabled={!values.seasonId}
            onChange={(e) => set('teamBId', e.target.value)}
            options={teamOptions}
            error={show(errors.teamBId)}
          />
        </div>
        <div className="form-row">
          <Select
            label={t('schedule.form.bestOf')}
            value={values.bestOf}
            onChange={(e) => {
              setBestOfChecked(true);
              set('bestOf', e.target.value);
            }}
            options={[
              {
                value: '',
                label: inheritedBo ? t('schedule.form.bestOfInherited', { value: labels.bestOf(inheritedBo) }) : t('schedule.form.bestOfInheritedUnknown'),
              },
              ...BEST_OF_VALUES.map((n) => ({ value: String(n), label: labels.bestOfLong(n) })),
            ]}
          />
          <Select
            label={t('schedule.form.kind')}
            value={values.kind}
            onChange={(e) => set('kind', e.target.value as MatchKind)}
            options={MATCH_KINDS.map((k) => ({ value: k, label: labels.matchKind(k), disabled: !kinds.includes(k) }))}
            error={show(errors.kind)}
          />
        </div>
        <div className="form-row">
          <Select
            label={t('schedule.sidePriority.label')}
            optional
            value={values.sidePriorityTeam}
            onChange={(e) => set('sidePriorityTeam', e.target.value as FormValues['sidePriorityTeam'])}
            options={[
              { value: '', label: t('schedule.sidePriority.none') },
              { value: 'TeamA', label: `${t('schedule.form.teamA')} · ${teamName(values.teamAId, '—')}` },
              { value: 'TeamB', label: `${t('schedule.form.teamB')} · ${teamName(values.teamBId, '—')}` },
            ]}
            hint={t('schedule.sidePriority.hint')}
          />
          <Select
            label={t('schedule.sidePriority.games')}
            value={values.sidePriorityGames}
            disabled={!values.sidePriorityTeam}
            onChange={(e) => set('sidePriorityGames', e.target.value)}
            options={Array.from({ length: Math.max(effectiveBo, priorityGames || 1) }, (_, i) => ({ value: String(i + 1), label: gamesLabel(i + 1) }))}
            error={show(errors.sidePriorityGames)}
          />
        </div>

        <h3 className="schedule-form__section">{t('schedule.form.sectionPlacement')}</h3>
        <div className="form-row">
          <Select
            label={t('schedule.form.stage')}
            optional
            value={values.stageId}
            disabled={!values.seasonId}
            onChange={(e) => setValues((v) => ({ ...v, stageId: e.target.value, groupId: '' }))}
            options={[{ value: '', label: t('schedule.form.noStage') }, ...(stages.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
          />
          <Select
            label={t('schedule.form.group')}
            optional
            value={values.groupId}
            disabled={!values.stageId}
            onChange={(e) => set('groupId', e.target.value)}
            options={[{ value: '', label: t('schedule.form.noGroup') }, ...(groups.data ?? []).map((g) => ({ value: g.id, label: g.name }))]}
          />
        </div>
        <div className="form-row">
          <Input
            label={t('schedule.form.round')}
            optional
            type="number"
            min={0}
            value={values.round}
            onChange={(e) => set('round', e.target.value)}
            error={show(errors.round)}
          />
          <Input
            label={t('schedule.form.matchOrder')}
            optional
            type="number"
            min={0}
            value={values.matchOrder}
            onChange={(e) => set('matchOrder', e.target.value)}
            error={show(errors.matchOrder)}
          />
        </div>
        <div className="form-row">
          <DateTimePicker
            label={t('schedule.form.scheduledStart')}
            optional
            value={values.scheduledStart}
            onChange={(v) => set('scheduledStart', v)}
            hint={match?.status === 'Postponed' ? t('schedule.form.postponedHint') : t('schedule.form.scheduledStartHint')}
          />
          <Input
            label={t('schedule.form.bracketPosition')}
            optional
            maxLength={64}
            value={values.bracketPosition}
            onChange={(e) => set('bracketPosition', e.target.value)}
          />
        </div>
        <div className="form-row">
          <VenueSelect
            label={t('venues.schedule.venue')}
            optional
            value={values.venueId}
            emptyLabel={t('venues.schedule.inherit')}
            hint={inheritedVenue ? `${t('venues.schedule.inherit')}: ${inheritedVenue}` : t('venues.schedule.hint')}
            onChange={(venueId) => set('venueId', venueId)}
          />
        </div>

        <h3 className="schedule-form__section">{t('schedule.form.sectionOther')}</h3>
        <div className="form-row">
          <Input
            label={t('schedule.form.code')}
            optional
            maxLength={64}
            value={values.code}
            placeholder={match?.code}
            onChange={(e) => set('code', e.target.value)}
            hint={creating ? t('schedule.form.codeHint') : t('schedule.form.codeKeepHint', { code: match?.code })}
            className="mono"
          />
          <Select
            label={t('schedule.form.referee')}
            optional
            value={values.assignedRefereeId}
            disabled={!values.tournamentId}
            onChange={(e) => set('assignedRefereeId', e.target.value)}
            options={[
              { value: '', label: t('schedule.form.noReferee') },
              ...(referees.data ?? []).map((r) => ({ value: r.userId, label: `${r.displayName} (${r.userName})` })),
              // Keep a referee that is no longer assigned to the tournament selectable.
              ...(values.assignedRefereeId && referees.data && !referees.data.some((r) => r.userId === values.assignedRefereeId)
                ? [{ value: values.assignedRefereeId, label: values.assignedRefereeId }]
                : []),
            ]}
          />
        </div>
        <TextArea
          label={t('schedule.form.description')}
          optional
          rows={2}
          maxLength={2000}
          value={values.description}
          onChange={(e) => set('description', e.target.value)}
        />

        <h3 className="schedule-form__section">{t('schedule.form.sectionSettings')}</h3>
        <Checkbox
          label={t('schedule.form.overrideSettings')}
          checked={values.overrideEnabled}
          disabled={!values.seasonId}
          onChange={(e) => set('overrideEnabled', e.target.checked)}
        />
        {values.overrideEnabled && values.seasonId && (
          <div className="schedule-form__settings">
            <div className="subtle">{t('schedule.form.overrideSettingsHint')}</div>
            <MatchSettingsEditor
              value={values.settings}
              effective={effective.data}
              onChange={(next) => set('settings', next)}
              errors={submitted ? settingsErrors : undefined}
            />
          </div>
        )}

        {!creating && (
          <TextArea
            label={t('schedule.form.reason')}
            optional
            rows={2}
            maxLength={1000}
            value={values.reason}
            hint={t('schedule.form.reasonHint')}
            onChange={(e) => set('reason', e.target.value)}
          />
        )}
      </form>
    </Modal>
  );
}
