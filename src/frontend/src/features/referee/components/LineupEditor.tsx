import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button } from '@/components/ui';
import { PLAYER_POSITIONS, SideBadge, useMatchLabels, type DraftSide, type MatchRosterPlayer, type PlayerPosition } from '@/features/matches';
import { isSelectable, suggestLineup, type LineupDraft } from '../logic';

export interface LineupEditorProps {
  title: ReactNode;
  side?: DraftSide | null;
  /** Match roster of the team (GET /api/matches/{id}/rosters). */
  roster: readonly MatchRosterPlayer[];
  value: LineupDraft;
  onChange: (value: LineupDraft) => void;
  /** Lineup before the change: changed positions are marked as substitutions. */
  previous?: LineupDraft | null;
  /** Translated validation error under the table. */
  error?: string | null;
  disabled?: boolean;
  /** Show the "auto-fill from roster" button (prepare). */
  allowSuggest?: boolean;
}

/**
 * Five positions, one roster player each (§16, §24.1). Suspended / ineligible players stay visible but cannot be
 * selected (with the reason); a player already placed on another position is disabled too.
 */
export function LineupEditor({ title, side, roster, value, onChange, previous, error, disabled, allowSuggest }: LineupEditorProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const sorted = [...roster].sort(
    (a, b) =>
      Number(isSelectable(b)) - Number(isSelectable(a)) ||
      Number(b.memberType === 'Player') - Number(a.memberType === 'Player') ||
      a.inGameName.localeCompare(b.inGameName),
  );
  const unavailable = roster.filter((r) => !isSelectable(r));

  const optionLabel = (r: MatchRosterPlayer, pos: PlayerPosition) => {
    const parts = [r.inGameName];
    if (r.primaryPosition) parts.push(labels.positionShort(r.primaryPosition));
    if (r.memberType === 'Substitute') parts.push(t('referee.lineup.substitute'));
    if (r.isSuspended) parts.push(`— ${t('referee.lineup.suspended')}`);
    else if (!r.isEligible) parts.push(`— ${t('referee.lineup.ineligible')}`);
    else {
      const usedAt = PLAYER_POSITIONS.find((p) => p !== pos && value[p] === r.playerId);
      if (usedAt) parts.push(`— ${t('referee.lineup.usedAt', { position: labels.positionShort(usedAt) })}`);
    }
    return parts.join(' · ');
  };

  return (
    <div className="ref-lineup">
      <div className="ref-lineup__head">
        <span className="ref-lineup__title">{title}</span>
        <span className="row" style={{ gap: 6 }}>
          {side && <SideBadge side={side} />}
          {allowSuggest && !disabled && (
            <Button size="sm" variant="ghost" icon="sync" onClick={() => onChange(suggestLineup(roster))}>
              {t('referee.lineup.suggest')}
            </Button>
          )}
        </span>
      </div>
      {roster.length === 0 ? (
        <div className="subtle">{t('referee.lineup.noRoster')}</div>
      ) : (
        <table className="ref-lineup__table">
          <tbody>
            {PLAYER_POSITIONS.map((pos) => {
              const changed = !!previous && !!previous[pos] && !!value[pos] && previous[pos] !== value[pos];
              return (
                <tr key={pos} className={changed ? 'ref-lineup__row--changed' : undefined}>
                  <th scope="row" title={labels.position(pos)}>
                    {labels.positionShort(pos)}
                  </th>
                  <td>
                    <select
                      className="select"
                      aria-label={`${labels.position(pos)}`}
                      value={value[pos]}
                      disabled={disabled}
                      onChange={(e) => onChange({ ...value, [pos]: e.target.value })}
                    >
                      <option value="">{t('referee.lineup.choose')}</option>
                      {sorted.map((r) => {
                        const usedElsewhere = PLAYER_POSITIONS.some((p) => p !== pos && value[p] === r.playerId);
                        return (
                          <option key={r.playerId} value={r.playerId} disabled={!isSelectable(r) || usedElsewhere}>
                            {optionLabel(r, pos)}
                          </option>
                        );
                      })}
                    </select>
                  </td>
                  <td style={{ width: 1 }}>{changed && <Badge tone="warning">{t('referee.lineup.sub')}</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {unavailable.length > 0 && (
        <div className="ref-lineup__unavailable subtle">
          {t('referee.lineup.unavailable')}:{' '}
          {unavailable
            .map((r) => `${r.inGameName} (${r.isSuspended ? t('referee.lineup.suspended') : t('referee.lineup.ineligible')})`)
            .join(', ')}
        </div>
      )}
      {error && (
        <div className="field__error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** Blue / Red toggle (optionally with a "keep current" choice). */
export function SideSelect({
  value,
  onChange,
  allowKeep,
  keepLabel,
  disabled,
  label,
}: {
  value: DraftSide | null;
  onChange: (side: DraftSide | null) => void;
  allowKeep?: boolean;
  keepLabel?: string;
  disabled?: boolean;
  label?: ReactNode;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const options: (DraftSide | null)[] = allowKeep ? [null, 'Blue', 'Red'] : ['Blue', 'Red'];
  return (
    <div className="field">
      {label && <span className="field__label">{label}</span>}
      <div className="ref-side-select" role="radiogroup">
        {options.map((side) => (
          <button
            key={side ?? 'keep'}
            type="button"
            role="radio"
            aria-checked={value === side}
            disabled={disabled}
            className={`ref-side-select__option${side ? ` ref-side-select__option--${side.toLowerCase()}` : ''}${value === side ? ' is-active' : ''}`}
            onClick={() => onChange(side)}
          >
            {side ? labels.side(side) : (keepLabel ?? t('referee.keepCurrent'))}
          </button>
        ))}
      </div>
    </div>
  );
}
