import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';
import type { IncidentStatus, PenaltyStatus, Severity, ViolationStatus } from './types';

/** Translated labels of the Discipline enums (unknown values fall back to the raw value). */
export function useDisciplineLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      incidentType: (v: string) => t(`discipline.incidentTypes.${v}`, { defaultValue: v }),
      severity: (v: string) => t(`discipline.severities.${v}`, { defaultValue: v }),
      incidentStatus: (v: string) => t(`discipline.incidentStatuses.${v}`, { defaultValue: v }),
      violationStatus: (v: string) => t(`discipline.violationStatuses.${v}`, { defaultValue: v }),
      penaltyType: (v: string) => t(`discipline.penaltyTypes.${v}`, { defaultValue: v }),
      penaltyTypeHint: (v: string) => t(`discipline.penaltyTypeHints.${v}`, { defaultValue: '' }),
      penaltyStatus: (v: string) => t(`discipline.penaltyStatuses.${v}`, { defaultValue: v }),
      targetType: (v: string) => t(`discipline.targetTypes.${v}`, { defaultValue: v }),
      scope: (v: string) => t(`discipline.scopes.${v}`, { defaultValue: v }),
      policy: (v: string) => t(`discipline.policies.${v}`, { defaultValue: v }),
      effect: (v: string) => t(`discipline.effects.${v}`, { defaultValue: v }),
      matchStatus: (v: string) => t(`discipline.matchStatuses.${v}`, { defaultValue: v }),
    }),
    [t],
  );
}

export const SEVERITY_TONE: Record<Severity, BadgeTone> = {
  Low: 'neutral',
  Medium: 'info',
  High: 'warning',
  Critical: 'danger',
};

export const INCIDENT_STATUS_TONE: Record<IncidentStatus, BadgeTone> = {
  Open: 'danger',
  Investigating: 'warning',
  InProgress: 'warning',
  Resolved: 'success',
  Closed: 'neutral',
  Cancelled: 'neutral',
};

export const VIOLATION_STATUS_TONE: Record<ViolationStatus, BadgeTone> = {
  Open: 'danger',
  UnderReview: 'warning',
  PenaltyIssued: 'primary',
  Dismissed: 'neutral',
  Closed: 'neutral',
};

export const PENALTY_STATUS_TONE: Record<PenaltyStatus, BadgeTone> = {
  Requested: 'warning',
  Active: 'danger',
  Rejected: 'neutral',
  Revoked: 'neutral',
  Expired: 'info',
};

export function tone<T extends string>(map: Record<T, BadgeTone>, value: string): BadgeTone {
  return (map as Record<string, BadgeTone>)[value] ?? 'neutral';
}
