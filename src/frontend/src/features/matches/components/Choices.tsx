import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChoiceGroup, type ChoiceOption, type ChoiceTone } from '@/components/ui';
import { teamLogo, teamName } from '../selectors';
import type { DraftSide, Guid, MatchSummaryDto } from '../types';
import { SideBadge } from './Badges';
import { TeamLogo } from './TeamLogo';

export interface SideChoiceProps {
  /** Selected side; `null` = keep the current side (with `allowKeep`) or nothing chosen yet. */
  value: DraftSide | null;
  onChange: (side: DraftSide | null) => void;
  /** The side the team has now (tagged "Current"). */
  current?: DraftSide | null;
  /**
   * `null` means "no change": the current side's card shows as selected and choosing it again reports `null`,
   * so there is no separate "keep" card.
   */
  allowKeep?: boolean;
  /** Opponent name: each card then says which side the opponent gets. */
  opponentName?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  size?: 'md' | 'lg';
  'aria-label'?: string;
}

const other = (side: DraftSide): DraftSide => (side === 'Blue' ? 'Red' : 'Blue');

/** Blue / Red side cards shared by the referee and team screens. */
export function SideChoice({ value, onChange, current, allowKeep, opponentName, label, hint, error, disabled, size, ...aria }: SideChoiceProps) {
  const { t } = useTranslation();
  const sideLabel = (side: DraftSide) => t(`matches.side.${side}`);
  const keeps = allowKeep && !!current;
  const options: ChoiceOption<DraftSide>[] = (['Blue', 'Red'] as const).map((side) => ({
    value: side,
    title: sideLabel(side),
    tag: current === side ? t('matches.sideChoice.current') : undefined,
    description: opponentName ? t('matches.sideChoice.opponent', { team: opponentName, side: sideLabel(other(side)) }) : undefined,
    leading: <span className={`side-swatch side-swatch--${side.toLowerCase()}`} />,
    tone: side === 'Blue' ? 'blue' : 'red',
  }));
  return (
    <ChoiceGroup<DraftSide>
      label={label}
      hint={hint}
      error={error}
      size={size}
      aria-label={aria['aria-label']}
      disabled={disabled}
      columns={2}
      value={value ?? (keeps ? current : null)}
      onChange={(v) => onChange(keeps && v === current ? null : v)}
      options={options}
    />
  );
}

type TeamMatch = Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamALogo' | 'teamBId' | 'teamBName' | 'teamBLogo'>;

export interface TeamChoiceProps {
  match: TeamMatch;
  value: Guid | '' | null;
  onChange: (teamId: Guid | '') => void;
  /** Current side of each team, shown under the name. */
  sideOfTeam?: (teamId: Guid) => DraftSide | null;
  /** Extra card before the two teams (e.g. "No team"), value `''`. */
  noneOption?: { title: ReactNode; description?: ReactNode };
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  /** Accent of the selected card: `side` follows the team's side colour. */
  tone?: ChoiceTone | 'side';
}

/** Team cards (logo, name, current side) for "which team" questions: target team, side chooser, winner. */
export function TeamChoice({ match, value, onChange, sideOfTeam, noneOption, label, hint, error, disabled, tone = 'primary' }: TeamChoiceProps) {
  const options: ChoiceOption<string>[] = [];
  if (noneOption) {
    options.push({
      value: '',
      title: noneOption.title,
      description: noneOption.description,
      leading: <span className="side-swatch side-swatch--keep">—</span>,
      tone: 'neutral',
    });
  }
  for (const id of [match.teamAId, match.teamBId]) {
    const side = sideOfTeam?.(id) ?? null;
    options.push({
      value: id,
      title: teamName(match, id),
      description: side ? <SideBadge side={side} long /> : undefined,
      leading: <TeamLogo src={teamLogo(match, id)} name={teamName(match, id)} size={32} />,
      tone: tone === 'side' ? (side === 'Blue' ? 'blue' : side === 'Red' ? 'red' : 'primary') : tone,
    });
  }
  return (
    <ChoiceGroup<string>
      label={label}
      hint={hint}
      error={error}
      disabled={disabled}
      columns={options.length}
      value={noneOption ? (value ?? '') : value || null}
      onChange={(v) => onChange(v)}
      options={options}
    />
  );
}
