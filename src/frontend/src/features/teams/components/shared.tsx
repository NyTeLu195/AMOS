import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FieldShell, Icon, useToast, type IconName, type SelectOption } from '@/components/ui';
import { useUserLookup } from '@/features/admin/api';
import { useErrorText } from '@/i18n/helpers';
import { apiBase } from '@/lib/api/config';
import { usePlayers, useTeams } from '../api';

/** Max upload size accepted by the backend for logos / avatars (Uploads.MaxImageBytes). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Public image (/api/files/logos|avatars/...) with a placeholder icon when missing. */
export function EntityImage({
  path,
  alt,
  size = 32,
  icon = 'users',
  round,
}: {
  path: string | null | undefined;
  alt: string;
  size?: number;
  icon?: IconName;
  round?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [path]);
  const style = { width: size, height: size };
  const cls = `entity-image${round ? ' entity-image--round' : ''}`;
  if (!path || failed) {
    return (
      <span className={`${cls} entity-image--empty`} style={style} aria-hidden="true">
        <Icon name={icon} size={Math.max(12, Math.round(size / 2))} />
      </span>
    );
  }
  return <img className={cls} style={style} src={`${apiBase}${path}`} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}

/** Button + hidden file input for logo / avatar uploads (image, ≤ 5 MB, checked before sending). */
export function ImageUploadButton({
  onUpload,
  label,
  disabled,
}: {
  onUpload: (file: File) => Promise<unknown>;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(t('teams.upload.notImage'));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error(t('teams.upload.tooLarge', { mb: 5 }));
      return;
    }
    setPending(true);
    try {
      await onUpload(file);
      toast.success(t('teams.upload.done'));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setPending(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <Button icon="file" size="sm" loading={pending} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {label}
      </Button>
    </>
  );
}

interface PickerProps {
  label: ReactNode;
  value: string;
  /** Label of the current value when it is not in the current search results. */
  valueLabel?: string | null;
  onChange: (value: string) => void;
  error?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  /** Adds an empty "None" option. */
  allowNone?: boolean;
  noneLabel?: string;
  optional?: boolean;
}

/** Search box + select. Results come from the server; the selected value is always kept as an option. */
function SearchPicker({
  label,
  value,
  valueLabel,
  onChange,
  error,
  hint,
  disabled,
  allowNone,
  noneLabel,
  optional,
  search,
  onSearch,
  options,
  loading,
}: PickerProps & { search: string; onSearch: (s: string) => void; options: SelectOption[]; loading: boolean }) {
  const { t } = useTranslation();
  const all = useMemo(() => {
    const list = [...options];
    if (value && !list.some((o) => o.value === value)) list.unshift({ value, label: valueLabel ?? value });
    const head: SelectOption[] = allowNone
      ? [{ value: '', label: noneLabel ?? t('common.none') }]
      : value
        ? []
        : [{ value: '', label: t('teams.picker.select'), disabled: true }];
    return [...head, ...list];
  }, [options, value, valueLabel, allowNone, noneLabel, t]);

  const id = useId();
  const status = loading ? t('common.loading') : options.length === 0 && search ? t('teams.picker.noResults') : undefined;
  return (
    <FieldShell id={id} label={label} hint={hint ?? status} error={error} optional={optional}>
      <div className="picker">
        <select
          id={id}
          className={`select${error ? ' select--invalid' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
        >
          {all.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="input"
          aria-label={t('common.search')}
          placeholder={t('teams.picker.searchPlaceholder')}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          disabled={disabled}
        />
      </div>
    </FieldShell>
  );
}

/** Picks a user with a given role through the staff lookup (GET /api/admin/users/lookup: Referees.Assign, Teams.Manage or Users.Manage). */
export function UserPicker({ role, excludeIds, ...props }: PickerProps & { role: string; excludeIds?: readonly string[] }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search.trim());
  const query = useUserLookup({ search: debounced || undefined, role }, !props.disabled);
  const options = useMemo(
    () =>
      (query.data ?? [])
        .filter((u) => !excludeIds?.includes(u.id))
        .map((u) => ({ value: u.id, label: `${u.displayName} (${u.userName})` })),
    [query.data, excludeIds],
  );
  return <SearchPicker {...props} search={search} onSearch={setSearch} options={options} loading={query.isFetching} />;
}

export function TeamPicker({ excludeIds, ...props }: PickerProps & { excludeIds?: readonly string[] }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search.trim());
  const query = useTeams({ search: debounced || undefined, page: 1, pageSize: 100 }, !props.disabled);
  const options = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter((tm) => !excludeIds?.includes(tm.id))
        .map((tm) => ({ value: tm.id, label: `${tm.shortName} · ${tm.fullName} (${tm.code})` })),
    [query.data, excludeIds],
  );
  return <SearchPicker {...props} search={search} onSearch={setSearch} options={options} loading={query.isFetching} />;
}

export function PlayerPicker({ teamId, excludeIds, ...props }: PickerProps & { teamId?: string; excludeIds?: readonly string[] }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search.trim());
  const query = usePlayers({ search: debounced || undefined, teamId: teamId || undefined, page: 1, pageSize: 100 }, !props.disabled);
  const options = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter((p) => !excludeIds?.includes(p.id))
        .map((p) => ({ value: p.id, label: `${p.inGameName} · ${p.fullName}${p.currentTeamName ? ` [${p.currentTeamName}]` : ''}` })),
    [query.data, excludeIds],
  );
  return <SearchPicker {...props} search={search} onSearch={setSearch} options={options} loading={query.isFetching} />;
}

/** "YYYY-MM-DD" → localized date. */
export function useDateFormat() {
  const { i18n, t } = useTranslation();
  return useMemo(() => {
    const locale = i18n.language === 'zh-Hant' ? 'zh-Hant-TW' : i18n.language === 'zh-Hans' ? 'zh-Hans-CN' : i18n.language;
    const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
    return (date: string | null | undefined) => {
      if (!date) return t('teams.common.notSet');
      const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
      return Number.isNaN(d.getTime()) ? date : fmt.format(d);
    };
  }, [i18n.language, t]);
}

/**
 * Some backend timestamps are serialized without a zone ("2026-12-01T18:32:58.002") although they are UTC;
 * treat a zone-less timestamp as UTC so it is not shifted by the browser's offset.
 */
export function asUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return /([zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`;
}

/** Empty string → null after trimming (optional text fields). */
export function orNull(value: string): string | null {
  const v = value.trim();
  return v ? v : null;
}
