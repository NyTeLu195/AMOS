import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';

/** Translated enum labels of the participant module (positions, statuses, transfer types, roster member types). */
export function useTeamLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      position: (p: string | null | undefined) => (p ? t(`teams.enums.position.${p}`, { defaultValue: p }) : t('teams.common.notSet')),
      teamStatus: (s: string) => t(`teams.enums.teamStatus.${s}`, { defaultValue: s }),
      playerStatus: (s: string) => t(`teams.enums.playerStatus.${s}`, { defaultValue: s }),
      transferType: (s: string) => t(`teams.enums.transferType.${s}`, { defaultValue: s }),
      memberType: (s: string | null | undefined) => (s ? t(`teams.enums.memberType.${s}`, { defaultValue: s }) : t('teams.common.notSet')),
    }),
    [t],
  );
}

export function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Retired':
      return 'neutral';
    default:
      return 'warning';
  }
}
