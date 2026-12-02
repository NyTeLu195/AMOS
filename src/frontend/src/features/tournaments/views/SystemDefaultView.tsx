import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ConfirmDialog, ErrorState, LoadingState, PageHeader, useToast } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { toApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useSystemDefault } from '../api';
import { MatchSettingsEditor } from '../settings/MatchSettingsEditor';
import { hasErrors, toMatchSettingsPayload, validateSettings } from '../settings/model';
import { TECHNICAL_DEFAULT, type MatchSettings, type SettingsOverride } from '../settings/types';

/** System Default configuration (§10): the base every season inherits. Admin only (System.Configure). */
export function SystemDefaultView() {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(Permissions.SystemConfigure);
  const query = useSystemDefault();
  const save = useInvalidatingMutation(({ settings, reason }: { settings: MatchSettings; reason: string }) => tournamentsApi.updateSystemDefault(settings, reason), [
    tournamentKeys.systemDefault,
    ['tournaments', 'effective'],
  ]);
  const [draft, setDraft] = useState<MatchSettings | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [conflict, setConflict] = useState(false);

  const serverKey = JSON.stringify(query.data ? toMatchSettingsPayload(query.data) : null);
  useEffect(() => {
    if (query.data) setDraft(toMatchSettingsPayload(query.data));
    // Reset the draft whenever the stored value changes.
  }, [serverKey]);

  if (query.isLoading || (!draft && !query.error)) return <LoadingState />;
  if (query.error || !query.data || !draft) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const dirty = JSON.stringify(draft) !== serverKey;
  const errors = validateSettings(draft);
  const invalid = hasErrors(errors);

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/tournaments">{t('nav.tournaments')}</Link>
        <span aria-hidden="true">/</span>
        <span>{t('tournaments.systemDefault.title')}</span>
      </div>
      <PageHeader
        title={t('tournaments.systemDefault.title')}
        subtitle={t('tournaments.systemDefault.subtitle')}
        actions={
          canEdit && (
            <>
              {dirty && <Badge tone="warning">{t('tournaments.settings.unsaved')}</Badge>}
              <Button variant="ghost" disabled={!dirty} onClick={() => setDraft(toMatchSettingsPayload(query.data!))}>
                {t('tournaments.settings.discard')}
              </Button>
              <Button onClick={() => setDraft(toMatchSettingsPayload(TECHNICAL_DEFAULT))}>{t('tournaments.systemDefault.loadTechnical')}</Button>
              <Button variant="primary" icon="check" disabled={!dirty || invalid} onClick={() => setConfirming(true)}>
                {t('common.save')}
              </Button>
            </>
          )
        }
      />
      {!canEdit && <Alert tone="info">{t('tournaments.systemDefault.readOnly')}</Alert>}
      {conflict && <Alert tone="warning">{t('ui.states.conflict')}</Alert>}
      {invalid && dirty && <Alert tone="danger">{t('ui.states.validation')}</Alert>}
      <Card>
        <MatchSettingsEditor
          mode="full"
          value={draft as SettingsOverride}
          effective={null}
          onChange={(next) => setDraft({ ...draft, ...(next as Partial<MatchSettings>) })}
          readOnly={!canEdit}
          errors={errors}
        />
      </Card>
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('tournaments.systemDefault.saveTitle')}
        message={t('tournaments.systemDefault.saveMessage')}
        warning={t('tournaments.settings.snapshotNotice')}
        confirmLabel={t('common.save')}
        onClose={() => setConfirming(false)}
        onConfirm={async (reason) => {
          try {
            await save.mutateAsync({ settings: draft, reason });
            setConflict(false);
            toast.success(t('tournaments.settings.saved'));
          } catch (err) {
            if (toApiError(err).isConflict) {
              setConflict(true);
              void query.refetch();
            }
            throw err;
          }
        }}
      />
    </div>
  );
}
