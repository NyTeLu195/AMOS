import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ConfirmDialog, ErrorState, LoadingState, useToast } from '@/components/ui';
import { toApiError } from '@/lib/api/errors';
import { useHeroCatalog, useHeroLookup } from '../api';
import { MatchSettingsEditor, MatchSettingsSummary } from '../settings/MatchSettingsEditor';
import { applyOverride, hasErrors, normalizeOverride, validateOverride } from '../settings/model';
import type { MatchSettings, SettingsOverride } from '../settings/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';

interface Query<T> {
  data: T | undefined;
  isLoading: boolean;
  error: unknown;
  refetch: () => unknown;
}

/**
 * Season / Stage configuration: inherited vs override per field, saved with a mandatory reason,
 * plus the effective settings resolved by the server (Match > Stage > Season > System Default).
 */
export function SettingsLevelPanel({
  level,
  saved,
  inherited,
  effective,
  canEdit,
  onSave,
}: {
  level: 'season' | 'stage';
  /** Override currently stored at this level. */
  saved: SettingsOverride | null;
  /** Resolved settings of the parent level. */
  inherited: Query<MatchSettings>;
  /** Server-resolved settings of this level (saved state). */
  effective: Query<MatchSettings>;
  canEdit: boolean;
  onSave: (settings: SettingsOverride | null, reason: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const savedNorm = useMemo(() => normalizeOverride(saved), [saved]);
  const savedKey = JSON.stringify(savedNorm);
  const [draft, setDraft] = useState<SettingsOverride>(savedNorm ?? {});
  const [confirming, setConfirming] = useState<'save' | 'clear' | null>(null);
  const [conflict, setConflict] = useState(false);

  // Reload the draft when the stored override changes (after save or refetch).
  useEffect(() => {
    setDraft(savedNorm ?? {});
  }, [savedKey]);

  const catalog = useHeroCatalog(hasPermission(Permissions.HeroesView));
  const heroNames = useHeroLookup(catalog.data);

  const draftNorm = normalizeOverride(draft);
  const dirty = JSON.stringify(draftNorm) !== savedKey;
  const errors = inherited.data ? validateOverride(inherited.data, draft) : {};
  const invalid = hasErrors(errors);
  const overrideCount = draftNorm ? Object.keys(draftNorm).length : 0;

  if (inherited.isLoading) return <LoadingState />;
  if (inherited.error || !inherited.data) return <ErrorState error={inherited.error} onRetry={() => void inherited.refetch()} />;

  const save = async (settings: SettingsOverride | null, reason: string) => {
    try {
      await onSave(settings, reason);
      setConflict(false);
      toast.success(t('tournaments.settings.saved'));
    } catch (err) {
      if (toApiError(err).isConflict) {
        setConflict(true);
        void effective.refetch();
      }
      throw err;
    }
  };

  return (
    <div className="settings-layout">
      <Card
        title={t(`tournaments.settings.title.${level}`)}
        subtitle={t(`tournaments.settings.subtitle.${level}`)}
        actions={
          <>
            <Badge tone={overrideCount ? 'primary' : 'neutral'}>{t('tournaments.settings.overrideCount', { count: overrideCount })}</Badge>
            {dirty && <Badge tone="warning">{t('tournaments.settings.unsaved')}</Badge>}
            {canEdit && (
              <>
                <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setDraft(savedNorm ?? {})}>
                  {t('tournaments.settings.discard')}
                </Button>
                <Button size="sm" variant="danger-ghost" disabled={!savedNorm} onClick={() => setConfirming('clear')}>
                  {t('tournaments.settings.clearAll')}
                </Button>
                <Button size="sm" variant="primary" icon="check" disabled={!dirty || invalid} onClick={() => setConfirming('save')}>
                  {t('common.save')}
                </Button>
              </>
            )}
          </>
        }
      >
        <div className="stack">
          {!canEdit && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
          {conflict && <Alert tone="warning">{t('ui.states.conflict')}</Alert>}
          {invalid && dirty && <Alert tone="danger">{t('ui.states.validation')}</Alert>}
          <MatchSettingsEditor value={draft} effective={inherited.data} onChange={setDraft} readOnly={!canEdit} errors={errors} />
        </div>
      </Card>
      <div className="settings-layout__aside">
        <Card title={t('tournaments.settings.effectiveTitle')} subtitle={t('tournaments.settings.effectiveHint')}>
          {effective.isLoading ? (
            <LoadingState />
          ) : effective.error || !effective.data ? (
            <ErrorState error={effective.error} onRetry={() => void effective.refetch()} />
          ) : (
            <MatchSettingsSummary settings={effective.data} heroNames={heroNames} />
          )}
        </Card>
        {dirty && !invalid && (
          <Card title={t('tournaments.settings.previewTitle')} subtitle={t('tournaments.settings.previewHint')}>
            <MatchSettingsSummary settings={applyOverride(inherited.data, draft)} heroNames={heroNames} />
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={confirming !== null}
        tone={confirming === 'clear' ? 'danger' : 'primary'}
        title={confirming === 'clear' ? t('tournaments.settings.clearTitle') : t('tournaments.settings.saveTitle')}
        message={confirming === 'clear' ? t('tournaments.settings.clearMessage') : t('tournaments.settings.saveMessage', { count: overrideCount })}
        warning={t('tournaments.settings.snapshotNotice')}
        confirmLabel={confirming === 'clear' ? t('tournaments.settings.clearAll') : t('common.save')}
        onClose={() => setConfirming(null)}
        onConfirm={(reason) => save(confirming === 'clear' ? null : draftNorm, reason)}
      />
    </div>
  );
}
