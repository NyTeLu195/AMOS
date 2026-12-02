import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNotificationMessage } from './messages';
import type { NotificationParams } from './types';

const SIDE_TOKEN = '\u0001side\u0001';
const DETAILS_TOKEN = '\u0001details\u0001';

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

/**
 * Notification message with highlights (ADR-044): the chosen side as a coloured chip and every substitution as
 * "player IN / player OUT" chips. Other messages render as plain translated text.
 */
export function NotificationText({ messageKey, parameters }: { messageKey: string; parameters: NotificationParams | null | undefined }) {
  const { t } = useTranslation();
  const params = parameters ?? {};
  const isSide = messageKey.startsWith('notifications.sides.');
  const changes = messageKey === 'notifications.lineup.substituted' && Array.isArray(params.changes) ? (params.changes as SubstitutionChange[]) : null;
  if (!isSide && !changes) return <>{formatNotificationMessage(t, messageKey, params)}</>;

  const side = typeof params.side === 'string' ? params.side : 'Blue';
  const text = formatNotificationMessage(t, messageKey, params, {
    ...(isSide ? { side: SIDE_TOKEN } : {}),
    ...(changes ? { details: DETAILS_TOKEN } : {}),
  });
  const parts: ReactNode[] = [];
  let afterDetails = false;
  text.split(/(\u0001side\u0001|\u0001details\u0001)/).forEach((part, i) => {
    const wasDetails = afterDetails;
    afterDetails = part === DETAILS_TOKEN;
    if (wasDetails && /^[.。]?$/.test(part)) return; // the list ends the sentence: no stray full stop
    if (part === SIDE_TOKEN) parts.push(<SideChip key={i} side={side} />);
    else if (part === DETAILS_TOKEN)
      parts.push(
        <span key={i} className="ntf-subs">
          {(changes ?? []).map((c, k) => (
            <SubstitutionLine key={k} position={c.position} playerIn={c.playerIn} playerOut={c.playerOut} />
          ))}
        </span>,
      );
    else if (part) parts.push(part);
  });
  return <>{parts}</>;
}
