import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, Checkbox, DataTable, EmptyState, ErrorAlert, Input, Modal, TextArea, useToast, type Column } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { disciplineApi, disciplineKeys, useCatalog, useInvalidatingMutation } from '../api';
import { PenaltyParamsEditor, useParamsSummary } from '../components/PenaltyParamsEditor';
import { useDisciplineLabels } from '../labels';
import { buildDefaultParameters, EMPTY_PARAMS, PENALTY_RULES, paramValuesFrom, validateParams, type ParamKey, type ParamValues } from '../penaltyRules';
import type { CatalogEntryDto } from '../types';
import type { PageFilter } from '../DisciplinePage';

/** Per-tournament penalty catalog (§31.3): enable / disable types, default parameters and duration. */
export function CatalogTab({ filter }: { filter: PageFilter }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const summary = useParamsSummary();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.PenaltiesManage);
  const query = useCatalog(filter.tournamentId || undefined);
  const [editing, setEditing] = useState<CatalogEntryDto | null>(null);

  const columns: Column<CatalogEntryDto>[] = [
    {
      key: 'type',
      header: t('discipline.penalties.fields.type'),
      sortValue: (c) => labels.penaltyType(c.penaltyType),
      render: (c) => (
        <>
          {labels.penaltyType(c.penaltyType)}
          <div className="table__cell-sub">{labels.penaltyTypeHint(c.penaltyType)}</div>
        </>
      ),
    },
    {
      key: 'enabled',
      header: t('discipline.catalog.columns.enabled'),
      sortValue: (c) => (c.isEnabled ? t('discipline.catalog.enabled') : t('discipline.catalog.disabled')),
      render: (c) => <Badge tone={c.isEnabled ? 'success' : 'neutral'}>{c.isEnabled ? t('discipline.catalog.enabled') : t('discipline.catalog.disabled')}</Badge>,
    },
    {
      key: 'kind',
      header: t('discipline.catalog.columns.kind'),
      sortValue: (c) => (PENALTY_RULES[c.penaltyType]?.resultAffecting ? t('discipline.catalog.resultAffecting') : t('discipline.catalog.administrative')),
      render: (c) =>
        PENALTY_RULES[c.penaltyType]?.resultAffecting ? (
          <Badge tone="warning">{t('discipline.catalog.resultAffecting')}</Badge>
        ) : (
          <span className="subtle">{t('discipline.catalog.administrative')}</span>
        ),
    },
    { key: 'defaults', header: t('discipline.catalog.columns.defaults'), render: (c) => summary(c.penaltyType, c.defaultParameters) || '—', sortValue: (c) => summary(c.penaltyType, c.defaultParameters) },
    {
      key: 'duration',
      header: t('discipline.catalog.columns.duration'),
      sortValue: (c) => c.defaultDurationDays || null,
      render: (c) => (c.defaultDurationDays ? t('discipline.catalog.days', { n: c.defaultDurationDays }) : '—'),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (c) =>
        canManage && (
          <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(c)}>
            {t('common.edit')}
          </Button>
        ),
    },
  ];

  return (
    <Card flush title={t('discipline.tabs.catalog')} subtitle={t('discipline.catalog.subtitle')}>
      {!canManage && (
        <div className="card__body">
          <Alert tone="info">{t('ui.states.readOnly')}</Alert>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={filter.tournamentId ? query.data : []}
        rowKey={(c) => c.penaltyType}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        rowClassName={(c) => (c.isEnabled ? undefined : 'discipline-row--muted')}
        empty={<EmptyState title={t('discipline.filters.selectTournament')} />}
      />
      <CatalogEntryDialog tournamentId={filter.tournamentId} entry={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

function CatalogEntryDialog({ tournamentId, entry, onClose }: { tournamentId: string; entry: CatalogEntryDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [enabled, setEnabled] = useState(true);
  const [params, setParams] = useState<ParamValues>(EMPTY_PARAMS);
  const [useDefaults, setUseDefaults] = useState(false);
  const [duration, setDuration] = useState('');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = useInvalidatingMutation(
    (body: Parameters<typeof disciplineApi.setCatalog>[1]) => disciplineApi.setCatalog(tournamentId, body),
    [disciplineKeys.catalogRoot],
  );

  useEffect(() => {
    if (!entry) return;
    setEnabled(entry.isEnabled);
    setParams(paramValuesFrom(entry.defaultParameters, { ...EMPTY_PARAMS, banSlots: '', maxSubstitutions: '' }));
    setUseDefaults(!!entry.defaultParameters);
    setDuration(entry.defaultDurationDays ? String(entry.defaultDurationDays) : '');
    setReason('');
    setSubmitted(false);
    setError(null);
  }, [entry]);

  if (!entry) return null;
  const type = entry.penaltyType;
  const rule = PENALTY_RULES[type];
  const editable = (rule?.params ?? []).filter((k: ParamKey) => k !== 'stageId' && k !== 'gameNumber');
  const paramErrors = useDefaults ? validateParams(type, params) : {};
  const durationInvalid = duration.trim() !== '' && !(Number.isInteger(Number(duration)) && Number(duration) > 0);
  const reasonMissing = !reason.trim();

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (reasonMissing || durationInvalid || Object.keys(paramErrors).length > 0 || save.isPending) return;
    setError(null);
    try {
      await save.mutateAsync({
        penaltyType: type,
        isEnabled: enabled,
        defaultParameters: useDefaults ? buildDefaultParameters(type, params) : null,
        defaultDurationDays: duration.trim() ? Number(duration) : null,
        reason: reason.trim(),
      });
      toast.success(t('discipline.catalog.saved', { type: labels.penaltyType(type) }));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open
      title={t('discipline.catalog.editTitle', { type: labels.penaltyType(type) })}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="catalog-entry-form" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="catalog-entry-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <Checkbox label={t('discipline.catalog.enableType')} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {!enabled && <Alert tone="warning">{t('discipline.catalog.disableWarning')}</Alert>}
        {editable.length > 0 && (
          <>
            <Checkbox label={t('discipline.catalog.setDefaults')} checked={useDefaults} onChange={(e) => setUseDefaults(e.target.checked)} />
            {useDefaults && (
              <PenaltyParamsEditor type={type} values={params} onChange={setParams} errors={submitted ? paramErrors : {}} defaultsOnly />
            )}
          </>
        )}
        <Input
          type="number"
          min={1}
          label={t('discipline.catalog.durationDays')}
          optional
          hint={t('discipline.catalog.durationHint')}
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          error={submitted && durationInvalid ? t('discipline.params.positive') : undefined}
        />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          rows={2}
          onChange={(e) => setReason(e.target.value)}
          error={submitted && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
