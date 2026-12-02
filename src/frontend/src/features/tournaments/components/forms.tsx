import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Input, Modal, Select, TextArea } from '@/components/ui';
import { orNull } from '@/features/teams/components/shared';
import { useTournamentLabels } from '../labels';
import {
  MANAGEMENT_MODES,
  SEASON_STATUSES,
  STAGE_TYPES,
  TOURNAMENT_STATUSES,
  type GroupRequest,
  type ManagementMode,
  type SeasonDto,
  type SeasonRequest,
  type SeasonStatus,
  type StageDto,
  type StageRequest,
  type StageType,
  type TournamentDto,
  type TournamentRequest,
  type TournamentStatus,
} from '../types';

const CODE_RE = /^[A-Za-z0-9_-]+$/;

/** Shared modal + form scaffolding: submitted flag, pending, server error. */
function useFormState<T>(open: boolean, init: () => T) {
  const [values, setValues] = useState<T>(init);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setValues(init());
      setSubmitted(false);
      setError(null);
    }
  }, [open]);
  const set = <K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value }));
  const run = async (e: FormEvent, invalid: boolean, action: () => Promise<unknown>, onDone: () => void) => {
    e.preventDefault();
    setSubmitted(true);
    if (invalid || pending) return;
    setPending(true);
    setError(null);
    try {
      await action();
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };
  return { values, set, submitted, pending, error, run };
}

function FormModal({
  id,
  open,
  title,
  pending,
  onClose,
  submitLabel,
  children,
  size,
  onSubmit,
}: {
  id: string;
  open: boolean;
  title: ReactNode;
  pending: boolean;
  onClose: () => void;
  submitLabel: ReactNode;
  children: ReactNode;
  size?: 'md' | 'lg';
  onSubmit: (e: FormEvent) => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      busy={pending}
      size={size}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form={id} loading={pending}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={id} className="form" onSubmit={onSubmit} noValidate>
        {children}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Tournament

export function TournamentFormModal({
  open,
  tournament,
  onClose,
  onSubmit,
}: {
  open: boolean;
  tournament: TournamentDto | null;
  onClose: () => void;
  onSubmit: (body: TournamentRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const f = useFormState(open, () => ({
    code: tournament?.code ?? '',
    name: tournament?.name ?? '',
    shortName: tournament?.shortName ?? '',
    description: tournament?.description ?? '',
    status: (tournament?.status ?? 'Draft') as TournamentStatus,
  }));
  const v = f.values;
  const errors = {
    code: !v.code.trim() ? t('validation.required') : !CODE_RE.test(v.code.trim()) ? t('tournaments.validation.codeFormat') : undefined,
    name: !v.name.trim() ? t('validation.required') : undefined,
  };
  const show = (m?: string) => (f.submitted ? m : undefined);
  return (
    <FormModal
      id="tournament-form"
      open={open}
      size="lg"
      pending={f.pending}
      onClose={onClose}
      title={tournament ? t('tournaments.list.editTitle', { name: tournament.name }) : t('tournaments.list.createTitle')}
      submitLabel={tournament ? t('common.save') : t('common.create')}
      onSubmit={(e) =>
        void f.run(
          e,
          Object.values(errors).some(Boolean),
          () =>
            onSubmit({
              code: v.code.trim().toUpperCase(),
              name: v.name.trim(),
              shortName: orNull(v.shortName),
              description: orNull(v.description),
              status: v.status,
            }),
          onClose,
        )
      }
    >
      <div className="form-row">
        <Input label={t('tournaments.fields.code')} value={v.code} maxLength={32} onChange={(e) => f.set('code', e.target.value)} hint={t('tournaments.fields.codeHint')} error={show(errors.code)} autoComplete="off" />
        <Input label={t('tournaments.fields.shortName')} value={v.shortName} maxLength={64} optional onChange={(e) => f.set('shortName', e.target.value)} />
      </div>
      <Input label={t('tournaments.fields.name')} value={v.name} maxLength={200} onChange={(e) => f.set('name', e.target.value)} error={show(errors.name)} />
      <Select
        label={t('fields.status')}
        value={v.status}
        onChange={(e) => f.set('status', e.target.value as TournamentStatus)}
        options={TOURNAMENT_STATUSES.map((s) => ({ value: s, label: labels.tournamentStatus(s) }))}
      />
      <TextArea label={t('tournaments.fields.description')} value={v.description} maxLength={4000} rows={4} optional onChange={(e) => f.set('description', e.target.value)} />
      <ErrorAlert error={f.error} />
    </FormModal>
  );
}

// ------------------------------------------------------------------ Season

export function SeasonFormModal({
  open,
  season,
  onClose,
  onSubmit,
}: {
  open: boolean;
  season: SeasonDto | null;
  onClose: () => void;
  onSubmit: (body: SeasonRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const f = useFormState(open, () => ({
    code: season?.code ?? '',
    name: season?.name ?? '',
    startDate: season?.startDate ?? '',
    endDate: season?.endDate ?? '',
    status: (season?.status ?? 'Planned') as SeasonStatus,
    managementMode: (season?.managementMode ?? 'Manual') as ManagementMode,
  }));
  const v = f.values;
  const errors = {
    code: !v.code.trim() ? t('validation.required') : !CODE_RE.test(v.code.trim()) ? t('tournaments.validation.codeFormat') : undefined,
    name: !v.name.trim() ? t('validation.required') : undefined,
    endDate: v.startDate && v.endDate && v.startDate > v.endDate ? t('tournaments.validation.dateOrder') : undefined,
  };
  const show = (m?: string) => (f.submitted ? m : undefined);
  const modeChanged = !!season && season.managementMode !== v.managementMode;
  return (
    <FormModal
      id="season-form"
      open={open}
      size="lg"
      pending={f.pending}
      onClose={onClose}
      title={season ? t('tournaments.seasons.editTitle', { name: season.name }) : t('tournaments.seasons.createTitle')}
      submitLabel={season ? t('common.save') : t('common.create')}
      onSubmit={(e) =>
        void f.run(
          e,
          Object.values(errors).some(Boolean),
          () =>
            onSubmit({
              code: v.code.trim().toUpperCase(),
              name: v.name.trim(),
              startDate: v.startDate || null,
              endDate: v.endDate || null,
              status: v.status,
              managementMode: v.managementMode,
            }),
          onClose,
        )
      }
    >
      <div className="form-row">
        <Input label={t('tournaments.fields.code')} value={v.code} maxLength={32} onChange={(e) => f.set('code', e.target.value)} hint={t('tournaments.seasons.codeHint')} error={show(errors.code)} autoComplete="off" />
        <Input label={t('tournaments.fields.name')} value={v.name} maxLength={200} onChange={(e) => f.set('name', e.target.value)} error={show(errors.name)} />
      </div>
      <div className="form-row">
        <Input type="date" label={t('tournaments.fields.startDate')} optional value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} />
        <Input
          type="date"
          label={t('tournaments.fields.endDate')}
          optional
          value={v.endDate}
          min={v.startDate || undefined}
          onChange={(e) => f.set('endDate', e.target.value)}
          error={show(errors.endDate)}
        />
      </div>
      <div className="form-row">
        <Select
          label={t('fields.status')}
          value={v.status}
          onChange={(e) => f.set('status', e.target.value as SeasonStatus)}
          options={SEASON_STATUSES.map((s) => ({ value: s, label: labels.seasonStatus(s) }))}
        />
        <Select
          label={t('tournaments.fields.managementMode')}
          value={v.managementMode}
          onChange={(e) => f.set('managementMode', e.target.value as ManagementMode)}
          options={MANAGEMENT_MODES.map((m) => ({ value: m, label: labels.managementMode(m) }))}
          hint={labels.managementModeHint(v.managementMode)}
        />
      </div>
      {modeChanged && <Alert tone="info">{t('tournaments.seasons.modeChangeNotice')}</Alert>}
      <ErrorAlert error={f.error} />
    </FormModal>
  );
}

// ------------------------------------------------------------------ Stage

export function StageFormModal({
  open,
  stage,
  nextOrder,
  onClose,
  onSubmit,
}: {
  open: boolean;
  stage: StageDto | null;
  nextOrder: number;
  onClose: () => void;
  onSubmit: (body: StageRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const f = useFormState(open, () => ({ name: stage?.name ?? '', type: (stage?.type ?? 'RoundRobin') as StageType, order: String(stage?.order ?? nextOrder) }));
  const v = f.values;
  const order = Number(v.order);
  const errors = {
    name: !v.name.trim() ? t('validation.required') : undefined,
    order: v.order.trim() === '' || !Number.isInteger(order) ? t('tournaments.validation.integer') : undefined,
  };
  const show = (m?: string) => (f.submitted ? m : undefined);
  return (
    <FormModal
      id="stage-form"
      open={open}
      pending={f.pending}
      onClose={onClose}
      title={stage ? t('tournaments.stages.editTitle', { name: stage.name }) : t('tournaments.stages.createTitle')}
      submitLabel={stage ? t('common.save') : t('common.create')}
      onSubmit={(e) => void f.run(e, Object.values(errors).some(Boolean), () => onSubmit({ name: v.name.trim(), type: v.type, order }), onClose)}
    >
      <Input label={t('tournaments.fields.name')} value={v.name} maxLength={200} onChange={(e) => f.set('name', e.target.value)} error={show(errors.name)} />
      <div className="form-row">
        <Select
          label={t('tournaments.fields.stageType')}
          value={v.type}
          onChange={(e) => f.set('type', e.target.value as StageType)}
          options={STAGE_TYPES.map((s) => ({ value: s, label: labels.stageType(s) }))}
        />
        <Input type="number" label={t('tournaments.fields.order')} value={v.order} onChange={(e) => f.set('order', e.target.value)} error={show(errors.order)} />
      </div>
      <ErrorAlert error={f.error} />
    </FormModal>
  );
}

// ------------------------------------------------------------------ Group

export function GroupFormModal({
  open,
  nextOrder,
  onClose,
  onSubmit,
}: {
  open: boolean;
  nextOrder: number;
  onClose: () => void;
  onSubmit: (body: GroupRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const f = useFormState(open, () => ({ name: '', order: String(nextOrder) }));
  const v = f.values;
  const order = Number(v.order);
  const errors = {
    name: !v.name.trim() ? t('validation.required') : undefined,
    order: v.order.trim() === '' || !Number.isInteger(order) ? t('tournaments.validation.integer') : undefined,
  };
  const show = (m?: string) => (f.submitted ? m : undefined);
  return (
    <FormModal
      id="group-form"
      open={open}
      pending={f.pending}
      onClose={onClose}
      title={t('tournaments.groups.createTitle')}
      submitLabel={t('common.create')}
      onSubmit={(e) => void f.run(e, Object.values(errors).some(Boolean), () => onSubmit({ name: v.name.trim(), order }), onClose)}
    >
      <div className="form-row">
        <Input label={t('tournaments.fields.name')} value={v.name} maxLength={100} onChange={(e) => f.set('name', e.target.value)} error={show(errors.name)} placeholder={t('tournaments.groups.namePlaceholder')} />
        <Input type="number" label={t('tournaments.fields.order')} value={v.order} onChange={(e) => f.set('order', e.target.value)} error={show(errors.order)} />
      </div>
      <ErrorAlert error={f.error} />
    </FormModal>
  );
}

export { FormModal, useFormState };
