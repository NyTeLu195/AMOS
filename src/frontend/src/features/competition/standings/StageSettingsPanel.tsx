import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, ConfirmDialog, ErrorState, Input, LoadingState, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, useCompetitionMutation, useStageCompetitionSettings } from '../api';

/** Per-stage engine options that are not match settings: AutoProgression, QualifiedCount (comp.StageSettings). */
export function StageSettingsPanel({ stageId }: { stageId: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.CompetitionManage);
  const query = useStageCompetitionSettings(stageId);
  const save = useCompetitionMutation((body: { autoProgression: boolean; qualifiedCount: number | null; reason: string }) =>
    competitionApi.updateStageSettings(stageId, body),
  );
  const [auto, setAuto] = useState(false);
  const [count, setCount] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setAuto(query.data.autoProgression);
    setCount(query.data.qualifiedCount?.toString() ?? '');
  }, [query.data]);

  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data!;
  const n = count.trim() === '' ? null : Number(count);
  const countInvalid = n !== null && (!Number.isInteger(n) || n < 1);
  const dirty = auto !== data.autoProgression || n !== data.qualifiedCount;

  return (
    <div className="form comp-settings">
      {!canManage && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
      <Checkbox
        label={t('competition.stageSettings.autoProgression')}
        checked={auto}
        disabled={!canManage}
        onChange={(e) => setAuto(e.target.checked)}
      />
      <p className="subtle">{t('competition.stageSettings.autoProgressionHint')}</p>
      <Input
        label={t('competition.stageSettings.qualifiedCount')}
        hint={t('competition.stageSettings.qualifiedCountHint')}
        type="number"
        min={1}
        optional
        disabled={!canManage}
        value={count}
        onChange={(e) => setCount(e.target.value)}
        error={countInvalid ? t('errors.VALIDATION_FIELD_INVALID', { field: t('competition.stageSettings.qualifiedCount') }) : undefined}
      />
      <p className="subtle">
        {data.updatedAt ? t('competition.stageSettings.updatedAt', { at: fmt.dateTime(data.updatedAt) }) : t('competition.stageSettings.neverUpdated')}
      </p>
      {canManage && (
        <div className="row">
          <Button variant="primary" disabled={!dirty || countInvalid} onClick={() => setConfirming(true)}>
            {t('common.save')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.stageSettings.confirmTitle')}
        message={t('competition.stageSettings.confirmMessage')}
        onConfirm={async (reason) => {
          await save.mutateAsync({ autoProgression: auto, qualifiedCount: n, reason });
          toast.success(t('competition.stageSettings.saved'));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
