import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PLAYER_POSITIONS, useMatchLabels, type PlayerPosition } from '@/features/matches';

/** "IN name" (green) — a player coming into the lineup. Without `name`: the label alone. */
export function InChip({ name }: { name?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <span className="lineup__chip lineup__chip--in tw-chip">
      <b>{t('matches.lineup.in')}</b>
      {name !== undefined && <> {name}</>}
    </span>
  );
}

/** "OUT name" (red, name struck through) — a player leaving the lineup. */
export function OutChip({ name }: { name: ReactNode }) {
  const { t } = useTranslation();
  return (
    <span className="lineup__chip lineup__chip--out tw-chip">
      <b>{t('matches.lineup.out')}</b> {name}
    </span>
  );
}

/** One substitution: short position · IN player · OUT player (team confirmation form and opponent notices). */
export function SwapLine({ position, playerIn, playerOut }: { position?: string | null; playerIn: ReactNode; playerOut: ReactNode }) {
  const labels = useMatchLabels();
  const known = !!position && (PLAYER_POSITIONS as readonly string[]).includes(position);
  return (
    <span className="tw-swap">
      {position && (
        <span className="tw-swap__pos" title={known ? labels.position(position as PlayerPosition) : undefined}>
          {known ? labels.positionShort(position as PlayerPosition) : position}
        </span>
      )}
      <InChip name={playerIn} />
      <OutChip name={playerOut} />
    </span>
  );
}
