import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, Input, Modal, Select, TextArea } from '@/components/ui';
import { useLabels } from '@/i18n/helpers';
import { useTeamLabels } from '../labels';
import { TEAM_STATUSES, type TeamDto, type TeamRequest, type TeamStatus } from '../types';
import { orNull, UserPicker } from './shared';

interface Values {
  code: string;
  fullName: string;
  shortName: string;
  countryRegion: string;
  description: string;
  status: TeamStatus;
  accountUserId: string;
}

function initial(team: TeamDto | null): Values {
  return {
    code: team?.code ?? '',
    fullName: team?.fullName ?? '',
    shortName: team?.shortName ?? '',
    countryRegion: team?.countryRegion ?? '',
    description: team?.description ?? '',
    status: team?.status ?? 'Active',
    accountUserId: team?.accountUserId ?? '',
  };
}

/** Create / edit a team (§11). The Team account must be a user with role Team not used by another team. */
export function TeamFormModal({
  open,
  team,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** null = create */
  team: TeamDto | null;
  onClose: () => void;
  onSubmit: (body: TeamRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const core = useLabels();
  const [values, setValues] = useState<Values>(() => initial(team));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(team));
      setSubmitted(false);
      setError(null);
    }
  }, [open, team]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  const errors = {
    code: !values.code.trim() ? t('validation.required') : !/^[A-Za-z0-9_-]+$/.test(values.code.trim()) ? t('teams.validation.codeFormat') : undefined,
    fullName: !values.fullName.trim() ? t('validation.required') : undefined,
    shortName: !values.shortName.trim() ? t('validation.required') : undefined,
  };
  const show = (m?: string) => (submitted ? m : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        code: values.code.trim().toUpperCase(),
        fullName: values.fullName.trim(),
        shortName: values.shortName.trim(),
        countryRegion: orNull(values.countryRegion),
        description: orNull(values.description),
        status: values.status,
        accountUserId: values.accountUserId || null,
      });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      busy={pending}
      onClose={onClose}
      title={team ? t('teams.teams.editTitle', { name: team.shortName }) : t('teams.teams.createTitle')}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="team-form" loading={pending}>
            {team ? t('common.save') : t('common.create')}
          </Button>
        </>
      }
    >
      <form id="team-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-row">
          <Input
            label={t('teams.fields.code')}
            value={values.code}
            maxLength={32}
            onChange={(e) => set('code', e.target.value)}
            hint={t('teams.teams.codeHint')}
            error={show(errors.code)}
            autoComplete="off"
          />
          <Input
            label={t('teams.fields.shortName')}
            value={values.shortName}
            maxLength={32}
            onChange={(e) => set('shortName', e.target.value)}
            error={show(errors.shortName)}
          />
        </div>
        <Input
          label={t('teams.fields.fullName')}
          value={values.fullName}
          maxLength={200}
          onChange={(e) => set('fullName', e.target.value)}
          error={show(errors.fullName)}
        />
        <div className="form-row">
          <Input
            label={t('teams.fields.countryRegion')}
            value={values.countryRegion}
            maxLength={64}
            optional
            onChange={(e) => set('countryRegion', e.target.value)}
          />
          <Select
            label={t('fields.status')}
            value={values.status}
            onChange={(e) => set('status', e.target.value as TeamStatus)}
            options={TEAM_STATUSES.map((s) => ({ value: s, label: labels.teamStatus(s) }))}
          />
        </div>
        <UserPicker
          role="Team"
          label={t('teams.fields.account')}
          value={values.accountUserId}
          valueLabel={team?.accountUserName}
          onChange={(v) => set('accountUserId', v)}
          allowNone
          noneLabel={t('teams.teams.noAccount')}
          hint={t('teams.teams.accountHint', { role: core.role('Team') })}
        />
        <TextArea
          label={t('teams.fields.description')}
          value={values.description}
          maxLength={4000}
          optional
          rows={3}
          onChange={(e) => set('description', e.target.value)}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
