import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, useToast } from '@/components/ui';
import { LineupView, type MatchRosterPlayer } from '@/features/matches';
import { teamPortalApi, usePreMatchMutation } from '@/features/prematch/api';
import { HistoryTimeline, WindowBadge } from '@/features/prematch/components';
import type { TeamPortalMatch } from '@/features/prematch/types';
import { LineupEditor } from '@/features/referee/components/LineupEditor';
import { emptyLineup, lineupFromEntries, lineupToEntries, sameLineup, validateLineup } from '@/features/referee/logic';
import '@/features/referee/referee.css';
import { useErrorText, useFormat } from '@/i18n/helpers';

/**
 * Game 1 lineup (ADR-055): saved = submitted, editable until the deadline or until the referee prepares the match.
 * The side stays the referee's choice; the referee may still adjust the lineup at Prepare (the team is told).
 */
export function LineupTab({ data }: { data: TeamPortalMatch }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const window = data.match.lineupWindow;
  const roster = useMemo<MatchRosterPlayer[]>(
    () =>
      data.roster.map((r) => ({
        playerId: r.playerId,
        inGameName: r.inGameName,
        fullName: r.fullName,
        isEligible: r.isEligible,
        isSuspended: r.isSuspended,
        memberType: r.memberType as MatchRosterPlayer['memberType'],
        primaryPosition: r.primaryPosition as MatchRosterPlayer['primaryPosition'],
      })),
    [data.roster],
  );
  const submitted = useMemo(() => (data.submittedLineup ? lineupFromEntries(data.submittedLineup) : null), [data.submittedLineup]);
  const [draft, setDraft] = useState(() => submitted ?? emptyLineup());
  const [touched, setTouched] = useState(false);

  // Server copy changed (another device of the team, or after saving): follow it unless the user is editing.
  useEffect(() => {
    if (!touched) setDraft(submitted ?? emptyLineup());
  }, [submitted, touched]);

  const save = usePreMatchMutation(() => teamPortalApi.submitLineup(data.match.id, lineupToEntries(draft)));
  const error = touched ? validateLineup(draft, roster) : null;
  const dirty = !submitted || !sameLineup(draft, submitted);
  const names = useMemo<Record<string, string>>(() => Object.fromEntries(roster.map((r) => [r.playerId, r.inGameName])), [roster]);

  const onSave = () =>
    save.mutate(undefined, {
      onSuccess: () => {
        setTouched(false);
        toast.success(t(submitted ? 'prematch.portal.lineupUpdatedToast' : 'prematch.portal.lineupSubmittedToast'));
      },
      onError: (e) => toast.error(errorText(e)),
    });

  const lastSubmit = data.lineupHistory.find((h) => h.action === 'LineupSubmitted' || h.action === 'LineupUpdated');

  return (
    <div className="tp-tab stack">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <WindowBadge window={window} label={t('prematch.portal.deadline')} />
        {submitted && lastSubmit && (
          <span className="muted">{t('prematch.portal.lineupLastSaved', { at: fmt.dateTime(lastSubmit.at), by: lastSubmit.actorName })}</span>
        )}
      </div>

      {data.preparedLineup && (
        <Card title={t('prematch.portal.preparedLineup')}>
          <p className="subtle">{t('prematch.portal.preparedLineupHint')}</p>
          <LineupView lineup={data.preparedLineup} playerNames={names} />
        </Card>
      )}

      {window.open ? (
        <>
          <Alert tone="info">{t('prematch.portal.lineupHint')}</Alert>
          <LineupEditor
            title={t('prematch.lineup')}
            roster={roster}
            value={draft}
            onChange={(v) => {
              setDraft(v);
              setTouched(true);
            }}
            error={error ? t(`errors.${error}`) : null}
            disabled={save.isPending}
            allowSuggest
          />
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" icon="send" loading={save.isPending} disabled={!!validateLineup(draft, roster) || !dirty} onClick={onSave}>
              {submitted ? t('prematch.portal.updateLineup') : t('prematch.portal.submitLineup')}
            </Button>
            {touched && submitted && dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(submitted);
                  setTouched(false);
                }}
              >
                {t('prematch.portal.discardChanges')}
              </Button>
            )}
          </div>
        </>
      ) : submitted ? (
        <Card title={t('prematch.portal.submittedLineup')}>
          <LineupView lineup={data.submittedLineup!} playerNames={names} />
        </Card>
      ) : (
        <Alert tone="warning">{t('prematch.portal.lineupNotSubmitted')}</Alert>
      )}

      <Card title={t('prematch.history.title')}>
        <HistoryTimeline entries={data.lineupHistory} />
      </Card>
    </div>
  );
}
