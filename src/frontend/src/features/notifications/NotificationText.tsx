import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TeamLogo, useMatch, type MatchSummaryDto } from '@/features/matches';
import { formatNotificationMessage } from './messages';
import type { NotificationParams } from './types';

/** Placeholder wrapped in control characters: never part of a translated text. */
const token = (name: string) => `\u0001${name}\u0001`;
const SIDE_TOKEN = token('side');
const DETAILS_TOKEN = token('details');

/** Team-name parameters of the notifications (ADR-044) and the parameter holding the same team's id. */
const TEAM_PARAMS: ReadonlyArray<[name: string, id: string | null]> = [
  ['teamName', 'teamId'],
  ['blueTeamName', 'blueTeamId'],
  ['redTeamName', 'redTeamId'],
  ['teamAName', null],
  ['teamBName', null],
];

interface SubstitutionChange {
  position?: string;
  playerOut?: string | null;
  playerIn?: string | null;
}

/** "Blue" / "Red" chip in the side colours. */
export function SideChip({ side }: { side: string }) {
  const { t } = useTranslation();
  const tone = side === 'Red' ? 'red' : 'blue';
  return <span className={`ntf-chip ntf-chip--${tone}`}>{t(`matches.sideShort.${side}`, { defaultValue: side })}</span>;
}

/** "Jungle: B IN · A OUT" with the incoming player in green and the outgoing one in red. */
export function SubstitutionLine({ position, playerIn, playerOut }: { position?: string; playerIn?: string | null; playerOut?: string | null }) {
  const { t } = useTranslation();
  return (
    <span className="ntf-sub">
      {position && <span className="ntf-sub__pos">{t(`matches.position.${position}`, { defaultValue: position })}:</span>}{' '}
      <span className="ntf-chip ntf-chip--in">
        {playerIn ?? '?'} {t('matches.lineup.in')}
      </span>{' '}
      <span className="ntf-chip ntf-chip--out">
        {playerOut ?? '?'} {t('matches.lineup.out')}
      </span>
    </span>
  );
}

/** Team name with its logo, kept on one line. */
export function TeamTag({ name, logo, size = 18 }: { name: string; logo: string | null | undefined; size?: number }) {
  return (
    <span className="ntf-team">
      <TeamLogo src={logo} name={name} size={size} />
      <span className="ntf-team__name">{name}</span>
    </span>
  );
}

/** Logo of a team of the match: by the id parameter when given, else by its short name (the name the text shows). */
function logoFor(match: MatchSummaryDto, id: unknown, name: string): string | null | undefined {
  if (id === match.teamAId || (id == null && name === match.teamAName)) return match.teamALogo;
  if (id === match.teamBId || (id == null && name === match.teamBName)) return match.teamBLogo;
  return undefined;
}

/**
 * Notification message with highlights (ADR-044): every team name with its logo (from the notification's match), the
 * chosen side as a coloured chip and every substitution as "player IN / player OUT" chips. Other messages render as
 * plain translated text.
 */
export function NotificationText({
  messageKey,
  parameters,
  matchId,
}: {
  messageKey: string;
  parameters: NotificationParams | null | undefined;
  /** The notification's match: team names get their logo. */
  matchId?: string | null;
}) {
  const { t } = useTranslation();
  const match = useMatch(matchId).data;
  const params = parameters ?? {};
  const isSide = messageKey.startsWith('notifications.sides.');
  const changes = messageKey === 'notifications.lineup.substituted' && Array.isArray(params.changes) ? (params.changes as SubstitutionChange[]) : null;

  const overrides: Record<string, unknown> = {};
  const nodes = new Map<string, (key: number) => ReactNode>();
  if (match) {
    for (const [param, idParam] of TEAM_PARAMS) {
      const name = params[param];
      if (typeof name !== 'string' || !name) continue;
      const logo = logoFor(match, idParam ? params[idParam] : null, name);
      if (logo === undefined) continue; // not a team of this match: plain name
      overrides[param] = token(param);
      nodes.set(token(param), (key) => <TeamTag key={key} name={name} logo={logo} />);
    }
  }
  if (isSide) {
    const side = typeof params.side === 'string' ? params.side : 'Blue';
    overrides.side = SIDE_TOKEN;
    nodes.set(SIDE_TOKEN, (key) => <SideChip key={key} side={side} />);
  }
  if (changes) {
    overrides.details = DETAILS_TOKEN;
    nodes.set(DETAILS_TOKEN, (key) => (
      <span key={key} className="ntf-subs">
        {changes.map((c, k) => (
          <SubstitutionLine key={k} position={c.position} playerIn={c.playerIn} playerOut={c.playerOut} />
        ))}
      </span>
    ));
  }
  if (nodes.size === 0) return <>{formatNotificationMessage(t, messageKey, params)}</>;

  const text = formatNotificationMessage(t, messageKey, params, overrides);
  const parts: ReactNode[] = [];
  let afterDetails = false;
  text.split(/(\u0001[a-zA-Z]+\u0001)/).forEach((part, i) => {
    const wasDetails = afterDetails;
    afterDetails = part === DETAILS_TOKEN;
    if (wasDetails && /^[.。]?$/.test(part)) return; // the list ends the sentence: no stray full stop
    const node = nodes.get(part);
    if (node) parts.push(node(i));
    else if (part) parts.push(part);
  });
  return <>{parts}</>;
}
