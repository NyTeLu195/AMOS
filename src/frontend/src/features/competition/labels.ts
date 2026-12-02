import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';
import type { BracketNodeState, QualificationStatus, TeamRef } from './types';

/** Translated enum / code labels of the Competition module. */
export function useCompetitionLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      criterion: (c: string) => t(`competition.criteria.${c}`, { defaultValue: c }),
      outcome: (o: string) => t(`competition.outcomes.${o}`, { defaultValue: o }),
      qualification: (s: string) => t(`competition.qualification.status.${s}`, { defaultValue: s }),
      source: (s: string) => t(`competition.qualification.source.${s}`, { defaultValue: s }),
      warning: (code: string) => t(`competition.warnings.${code}`, { defaultValue: code }),
      pointsMode: (m: string) => t(`competition.pointsMode.${m}`, { defaultValue: m }),
      drawMethod: (m: string) => t(`competition.engine.groupDraw.methods.${m}`, { defaultValue: m }),
      bracketFormat: (f: string) => t(`competition.engine.bracket.formats.${f}`, { defaultValue: f }),
      bracketSection: (s: string) => t(`competition.engine.bracket.sections.${s}`, { defaultValue: s }),
      nodeState: (s: string) => t(`competition.engine.bracket.states.${s}`, { defaultValue: s }),
    }),
    [t],
  );
}

export const QUALIFICATION_TONE: Record<QualificationStatus, BadgeTone> = {
  Pending: 'neutral',
  Qualified: 'success',
  Eliminated: 'danger',
};

export const NODE_STATE_TONE: Record<BracketNodeState, BadgeTone> = {
  Pending: 'neutral',
  Ready: 'info',
  Scheduled: 'primary',
  Completed: 'success',
  Bye: 'neutral',
  Void: 'warning',
};

/** Display name of a team reference (short name → code → shortened id). */
export function teamLabel(team: TeamRef | null | undefined): string {
  if (!team) return '—';
  return team.shortName || team.code || team.teamId.slice(0, 8);
}

/** Signed number for points / differences (+2, −1.5, 0). */
export function signed(n: number, format: (n: number) => string): string {
  if (n > 0) return `+${format(n)}`;
  if (n < 0) return `−${format(Math.abs(n))}`;
  return format(0);
}
