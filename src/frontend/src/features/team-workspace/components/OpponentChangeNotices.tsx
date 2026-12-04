import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon, Modal, useToast } from '@/components/ui';
import { opponentOf, SideBadge, teamLogo, teamName, type DraftSide, type MatchSummaryDto } from '@/features/matches';
import { TeamTag, useAcknowledge, useNotifications, type NotificationDto } from '@/features/notifications';
import { useErrorText } from '@/i18n/helpers';
import { SwapLine } from './SwapChips';

/**
 * Side choices (changed or kept from the previous game) and lineup changes the opponent must acknowledge (ADR-044 keys,
 * plus the older ones still stored).
 */
const SIDE_KEYS: ReadonlySet<string> = new Set(['notifications.sides.changed', 'notifications.sides.chosen', 'notifications.confirmation.sideChanged']);
const LINEUP_KEYS: ReadonlySet<string> = new Set(['notifications.lineup.substituted', 'notifications.confirmation.substitution']);

/** Placeholder for the team name in a translated title: replaced by the name with its logo. */
const TEAM_TOKEN = 'team';

/** Translated text with the team placeholder replaced by `team`. */
function withTeam(text: string, team: ReactNode): ReactNode[] {
  return text.split(TEAM_TOKEN).flatMap((part, i) => (i === 0 ? [part] : [<Fragment key={i}>{team}</Fragment>, part])).filter((p) => p !== '');
}

interface LineupChange {
  position: string;
  playerOut?: string | null;
  playerIn?: string | null;
}

export interface OpponentChangeNoticesProps {
  match: MatchSummaryDto;
  /** Another popup of the room is open: wait before opening this one. */
  suspended?: boolean;
  /** Reports whether the popup is open (the room shows one popup at a time). */
  onPopupChange?: (open: boolean) => void;
}

/**
 * The opponent chose its side or changed its lineup between games: this team must confirm it received the information
 * ("Đã nhận thông tin"). Shown as a popup (one entry per notice); when closed without answering, a bar keeps the count
 * with a button to reopen it. The referee follows the acknowledgement state (Notifications.Monitor). Kept fresh by the
 * global NotificationsListener (`notification.created` / `notification.acknowledged`).
 */
export function OpponentChangeNotices({ match, suspended, onPopupChange }: OpponentChangeNoticesProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const query = useNotifications({ page: 1, pageSize: 50 });
  const acknowledge = useAcknowledge();
  const [ackId, setAckId] = useState<string | null>(null);
  /** Notices the user closed the popup on (still pending: the bar offers to reopen). */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const pending = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter(
          (n) =>
            n.matchId === match.id &&
            (SIDE_KEYS.has(n.messageKey) || LINEUP_KEYS.has(n.messageKey)) &&
            n.requiresAcknowledgement &&
            !n.acknowledgedAt,
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [query.data, match.id],
  );
  const hasNew = pending.some((n) => !dismissed.has(n.id));
  const open = pending.length > 0 && hasNew && !suspended;
  useEffect(() => {
    onPopupChange?.(open);
  }, [open, onPopupChange]);

  if (pending.length === 0) return null;

  const onAcknowledge = (n: NotificationDto) => {
    setAckId(n.id);
    acknowledge.mutate(n.id, {
      onSuccess: () => toast.success(t('teamWorkspace.notices.acknowledged')),
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setAckId(null),
    });
  };

  const notice = (n: NotificationDto) => {
    const p = (n.parameters ?? {}) as Record<string, unknown>;
    const changedTeamId = typeof p.teamId === 'string' ? p.teamId : null;
    const team = (typeof p.teamName === 'string' && p.teamName) || (changedTeamId ? teamName(match, changedTeamId) : t('teamWorkspace.notices.opponent'));
    const ownTeamId = changedTeamId === match.teamAId || changedTeamId === match.teamBId ? opponentOf(match, changedTeamId) : null;
    // Team names with their logo (the changed team; this team for its own side).
    const teamTag = changedTeamId ? <TeamTag name={team} logo={teamLogo(match, changedTeamId)} size={22} /> : team;
    const ownTag = ownTeamId ? <TeamTag name={teamName(match, ownTeamId)} logo={teamLogo(match, ownTeamId)} size={22} /> : t('teamWorkspace.notices.ownTeam');
    const game = p.gameNumber ?? '?';
    let title: ReactNode[];
    let details: ReactNode[] = [];
    if (SIDE_KEYS.has(n.messageKey)) {
      const side: DraftSide = p.side === 'Blue' || p.side === 'Red' ? p.side : changedTeamId && p.blueTeamId === changedTeamId ? 'Blue' : 'Red';
      const ownSide: DraftSide = side === 'Blue' ? 'Red' : 'Blue';
      // Every game the side is chosen (same as before or not): always "chose", never "switched".
      title = withTeam(t('teamWorkspace.notices.sideTitle', { team: TEAM_TOKEN, game }), teamTag);
      // Both sides as large colour pills: the opponent's, then the one this team plays.
      details = [
        <span className="tw-notice__sides">
          <span className="tw-notice__side">
            <span className="tw-notice__who">{teamTag}</span>
            <SideBadge side={side} long size="lg" />
          </span>
          <span className="tw-notice__side">
            <span className="tw-notice__who">{ownTag}</span>
            <SideBadge side={ownSide} long size="lg" />
          </span>
        </span>,
      ];
    } else {
      title = withTeam(t('teamWorkspace.notices.lineupTitle', { team: TEAM_TOKEN, game }), teamTag);
      const changes = Array.isArray(p.changes) ? (p.changes as LineupChange[]) : [];
      details = changes.map((c, i) => <SwapLine key={i} position={c.position} playerIn={c.playerIn ?? '?'} playerOut={c.playerOut ?? '?'} />);
      if (details.length === 0) details = [t('teamWorkspace.notices.lineupGeneric')];
    }
    return (
      <div key={n.id} className="tw-notice" role="alert">
        <Icon name="info" className="tw-notice__icon" />
        <div className="tw-notice__body">
          <div className="tw-notice__title">{title}</div>
          <ul className="tw-notice__details">
            {details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
        <Button variant="primary" icon="check" loading={ackId === n.id} disabled={!!ackId && ackId !== n.id} onClick={() => onAcknowledge(n)}>
          {t('teamWorkspace.notices.acknowledge')}
        </Button>
      </div>
    );
  };

  return (
    <>
      <div className="tw-notice-bar" role="status">
        <Icon name="alert" className="tw-notice__icon" />
        <span className="tw-notice-bar__text">{t('teamWorkspace.notices.pendingBar', { n: pending.length })}</span>
        <Button size="sm" variant="primary" onClick={() => setDismissed(new Set())}>
          {t('teamWorkspace.notices.open')}
        </Button>
      </div>
      <Modal
        open={open}
        size="lg"
        title={t('teamWorkspace.notices.popupTitle')}
        onClose={() => setDismissed(new Set(pending.map((n) => n.id)))}
      >
        <div className="tw-notices">
          {pending.map(notice)}
          <div className="tw-notice__hint">{t('teamWorkspace.notices.hint')}</div>
        </div>
      </Modal>
    </>
  );
}
