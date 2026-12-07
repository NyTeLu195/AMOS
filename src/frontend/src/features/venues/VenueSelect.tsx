import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from '@/components/ui';
import { useVenues } from '@/features/prematch/api';

export interface VenueSelectProps {
  label?: ReactNode;
  /** Selected venue id; '' = none / inherited. */
  value: string;
  onChange: (venueId: string) => void;
  /** Label of the empty option ('' value), e.g. "Same as season". Defaults to "No venue". */
  emptyLabel?: string;
  /** Hide the empty option (a venue is required); a placeholder is still shown while nothing is selected. */
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
}

/**
 * Select of the active venues plus an "inherit" / none option (ADR-055). A selected venue that has since been
 * deactivated stays selectable (marked inactive) so editing never silently drops it.
 */
export function VenueSelect({ label, value, onChange, emptyLabel, required, hint, error, optional, disabled, className, id }: VenueSelectProps) {
  const { t } = useTranslation();
  const venues = useVenues(true);
  const all = venues.data ?? [];
  const active = all.filter((v) => v.isActive);
  const selected = value ? all.find((v) => v.id === value) : undefined;

  const options: SelectOption[] = [];
  if (!required || !value) {
    options.push({ value: '', label: required ? t('venues.select.choose') : (emptyLabel ?? t('venues.select.none')), disabled: required });
  }
  options.push(...active.map((v) => ({ value: v.id, label: `${v.code} — ${v.name}` })));
  if (value && !active.some((v) => v.id === value)) {
    options.push({
      value,
      label: selected
        ? t('venues.select.inactive', { name: `${selected.code} — ${selected.name}` })
        : venues.isLoading
          ? '…'
          : t('venues.select.unknown'),
    });
  }

  return (
    <Select
      id={id}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      disabled={disabled}
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={options}
    />
  );
}
