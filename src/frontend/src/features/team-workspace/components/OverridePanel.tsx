import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Modal, useToast } from '@/components/ui';
import {
  Countdown,
  LineupView,
  SideBadge,
  lineupSubstitutions,
  matchesApi,
  sideOf,
  teamName,
  useMatchCommand,
  type Guid,
  type LiveSnapshot,
  type PendingOverrideView,
} from '@/features/matches';
import { useErrorText } from '@/i18n/helpers';
import { PasswordDialog } from './PasswordDialog';

export interface OverridePanelProps {
  snapshot: LiveSnapshot;
  teamId: Guid;
  receivedAt: number;
  canAct: boolean;
  /** player id → name (snapshot lineups + own roster). The opponent's roster is not visible to a Team account. */
  playerNames: Record<Guid, string>;
  /** Another popup of the room is open: do not open the proposal over it. */
  suspended?: boolean;
  /** Reports whether one of the override popups is open (the room shows one popup at a time). */
  onPopupChange?: (open: boolean) => void;
}

/**
 * Referee Override Case 2 (§27.2, ADR-052): after a team confirmed, the Referee proposes a change to that team's side /
 * lineup; that team (the target) must Accept or Reject (password when `settings.overridePasswordConfirmation`). The
 * other team only sees the status, then acknowledges the side / lineup notice once the change is applied.
 * On the page a compact status bar; the proposal (before / after) and the answer buttons are a popup, opened by
 * itself once for the team that must answer.
 */
export function OverridePanel({ snapshot, teamId, receivedAt, canAct, playerNames, suspended, onPopupChange }: OverridePanelProps) {
  const pending = snapshot.pendingOverrides.filter((o) => o.canRespond || o.targetTeamId === teamId || o.opponentTeamId === teamId);
  if (pending.length === 0) return null;
  return (
    <>
      {pending.map((o) => (
        <OverrideCard
          key={o.id}
          snapshot={snapshot}
          override={o}
          teamId={teamId}
          receivedAt={receivedAt}
          canAct={canAct}
          names={playerNames}
          suspended={suspended}
          onPopupChange={onPopupChange}
        />
      ))}
    </>
  );
}

function OverrideCard({
  snapshot,
  override: o,
  teamId,
  receivedAt,
  canAct,
  names,
  suspended,
  onPopupChange,
}: {
  snapshot: LiveSnapshot;
  override: PendingOverrideView;
  teamId: Guid;
  receivedAt: number;
  canAct: boolean;
  names: Record<Guid, string>;
  suspended?: boolean;
  onPopupChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const match = snapshot.match;
  const [dialog, setDialog] = useState<'accept' | 'reject' | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const autoOpened = useRef(false);
  const answered = useRef(false);
  const requirePassword = snapshot.settings?.overridePasswordConfirmation ?? true;
  const game = snapshot.games.find((g) => g.id === o.gameId);
  const target = teamName(match, o.targetTeamId);
  const mustRespond = o.canRespond && canAct;

  useEffect(() => {
    onPopupChange?.(detailsOpen || dialog !== null);
  }, [detailsOpen, dialog, onPopupChange]);
  useEffect(() => () => onPopupChange?.(false), [onPopupChange]);
  // The target team must answer: open the proposal by itself once.
  useEffect(() => {
    if (!mustRespond || suspended || autoOpened.current) return;
    autoOpened.current = true;
    setDetailsOpen(true);
  }, [mustRespond, suspended]);

  const accept = useMatchCommand(match.id, (body: { password: string | null; note: string | null }) => matchesApi.acceptOverride(o.id, body));
  const reject = useMatchCommand(match.id, (body: { password: string | null; note: string | null }) => matchesApi.rejectOverride(o.id, body));

  const prevSide = sideOf(o.previous, o.targetTeamId);
  const nextSide = sideOf(o.proposed, o.targetTeamId);
  const sideChanged = prevSide !== nextSide;
  const changedIds = o.proposed.lineup.filter((e) => !o.previous.lineup.some((p) => p.playerId === e.playerId && p.position === e.position)).map((e) => e.playerId);
  const replacements = Object.fromEntries(
    Object.entries(lineupSubstitutions(o.previous.lineup, o.proposed.lineup)).map(([inId, outId]) => [inId, names[outId] ?? '?']),
  );
  const title = t('teamWorkspace.override.title', { number: game?.gameNumber ?? '?' });

  const respond = (kind: 'accept' | 'reject') => {
    setDetailsOpen(false);
    setDialog(kind);
  };

  return (
    <section className={'tw-confirm-bar' + (mustRespond ? ' tw-confirm-bar--open' : '')}>
      <div className="tw-confirm-bar__head">
        <span className="tw-confirm-bar__title">{title}</span>
        <Badge tone="warning">{t('matches.overrideStatus.Pending')}</Badge>
        <span className="subtle">{t('teamWorkspace.override.subtitle', { team: target })}</span>
      </div>
      <div className="tw-confirm-bar__body">
        <div className="tw-confirm-bar__state">
          <Countdown timer={o.timer} receivedAt={receivedAt} size="lg" label={t('teamWorkspace.override.timeLeft')} showBar />
        </div>
        <Button variant={mustRespond ? 'primary' : undefined} onClick={() => setDetailsOpen(true)} className="tw-confirm-bar__open">
          {t('teamWorkspace.override.openProposal')}
        </Button>
      </div>

      <Modal
        open={detailsOpen}
        size="lg"
        title={title}
        onClose={() => setDetailsOpen(false)}
        footer={
          mustRespond ? (
            <>
              <Button variant="danger" icon="x" onClick={() => respond('reject')}>
                {t('teamWorkspace.override.reject')}
              </Button>
              <Button variant="primary" icon="check" onClick={() => respond('accept')}>
                {t('teamWorkspace.override.accept')}
              </Button>
            </>
          ) : (
            <Button onClick={() => setDetailsOpen(false)}>{t('common.close')}</Button>
          )
        }
      >
        <div className="stack">
          {mustRespond ? (
            <Alert tone="warning">{t('teamWorkspace.override.mustRespond', { team: target })}</Alert>
          ) : o.opponentTeamId === teamId ? (
            <Alert tone="info">{t('teamWorkspace.override.opponentInfo', { team: target })}</Alert>
          ) : null}
          <Countdown timer={o.timer} receivedAt={receivedAt} label={t('teamWorkspace.override.timeLeft')} showBar />
          <dl className="kv">
            <dt>{t('teamWorkspace.override.reason')}</dt>
            <dd>{o.reason}</dd>
          </dl>
          <div className="grid-2 tw-override-compare">
            <div className="stack-sm">
              <h3 className="tw-section-title">{t('teamWorkspace.override.previous')}</h3>
              <div className="row">
                <span className="muted">{t('teamWorkspace.override.sideOf', { team: target })}</span>
                <SideBadge side={prevSide} long />
              </div>
              <LineupView lineup={o.previous.lineup} playerNames={names} />
            </div>
            <div className="stack-sm">
              <h3 className="tw-section-title">{t('teamWorkspace.override.proposed')}</h3>
              <div className="row">
                <span className="muted">{t('teamWorkspace.override.sideOf', { team: target })}</span>
                <SideBadge side={nextSide} long />
                {sideChanged && <Badge tone="warning">{t('teamWorkspace.override.changed')}</Badge>}
              </div>
              <LineupView lineup={o.proposed.lineup} playerNames={names} highlightPlayerIds={changedIds} replacements={replacements} />
            </div>
          </div>
        </div>
      </Modal>

      <PasswordDialog
        open={dialog !== null}
        title={dialog === 'reject' ? t('teamWorkspace.override.rejectTitle') : t('teamWorkspace.override.acceptTitle')}
        message={dialog === 'reject' ? t('teamWorkspace.override.rejectMessage', { team: target }) : t('teamWorkspace.override.acceptMessage', { team: target })}
        confirmLabel={dialog === 'reject' ? t('teamWorkspace.override.reject') : t('teamWorkspace.override.accept')}
        tone={dialog === 'reject' ? 'danger' : 'primary'}
        requirePassword={requirePassword}
        withNote
        onClose={() => {
          setDialog(null);
          // Cancelled: back to the proposal while an answer is still expected.
          if (mustRespond && !answered.current) setDetailsOpen(true);
        }}
        onFailed={(e) => toast.error(errorText(e))}
        onSubmit={async (password, note) => {
          const body = { password: requirePassword ? password : null, note: note || null };
          if (dialog === 'reject') {
            await reject.mutateAsync(body);
            answered.current = true;
            toast.info(t('teamWorkspace.override.rejected'));
          } else {
            await accept.mutateAsync(body);
            answered.current = true;
            toast.success(t('teamWorkspace.override.accepted'));
          }
        }}
      />
    </section>
  );
}
