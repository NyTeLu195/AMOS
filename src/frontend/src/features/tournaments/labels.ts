import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';

/** Translated enum labels of the tournament structure. */
export function useTournamentLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      tournamentStatus: (s: string) => t(`tournaments.enums.tournamentStatus.${s}`, { defaultValue: s }),
      seasonStatus: (s: string) => t(`tournaments.enums.seasonStatus.${s}`, { defaultValue: s }),
      managementMode: (s: string) => t(`tournaments.enums.managementMode.${s}`, { defaultValue: s }),
      managementModeHint: (s: string) => t(`tournaments.enums.managementModeHint.${s}`, { defaultValue: '' }),
      stageType: (s: string) => t(`tournaments.enums.stageType.${s}`, { defaultValue: s }),
    }),
    [t],
  );
}

export function tournamentStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Draft':
    case 'Planned':
      return 'info';
    case 'Cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}
