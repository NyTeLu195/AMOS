import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Input, Modal, Select } from '@/components/ui';
import { useTeamLabels } from '../labels';
import {
  PLAYER_POSITIONS,
  PLAYER_STATUSES,
  type PlayerDto,
  type PlayerPosition,
  type PlayerRequest,
  type PlayerStatus,
} from '../types';
import { orNull } from './shared';

interface Values {
  fullName: string;
  inGameName: string;
  dateOfBirth: string;
  nationality: string;
  primaryPosition: string;
  secondaryPosition: string;
  status: PlayerStatus;
}

function initial(p: PlayerDto | null): Values {
  return {
    fullName: p?.fullName ?? '',
    inGameName: p?.inGameName ?? '',
    dateOfBirth: p?.dateOfBirth ?? '',
    nationality: p?.nationality ?? '',
    primaryPosition: p?.primaryPosition ?? '',
    secondaryPosition: p?.secondaryPosition ?? '',
    status: p?.status ?? 'Active',
  };
}

/** Create / edit a player (§12). The current team changes only through transfers (§13). */
export function PlayerFormModal({
  open,
  player,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** null = create */
  player: PlayerDto | null;
  onClose: () => void;
  onSubmit: (body: PlayerRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const [values, setValues] = useState<Values>(() => initial(player));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(player));
      setSubmitted(false);
      setError(null);
    }
  }, [open, player]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const today = new Date().toISOString().slice(0, 10);

  const errors = {
    fullName: !values.fullName.trim() ? t('validation.required') : undefined,
    inGameName: !values.inGameName.trim() ? t('validation.required') : undefined,
    dateOfBirth: values.dateOfBirth && values.dateOfBirth > today ? t('teams.validation.dateInFuture') : undefined,
  };
  const show = (m?: string) => (submitted ? m : undefined);
  const positionOptions = [
    { value: '', label: t('teams.common.notSet') },
    ...PLAYER_POSITIONS.map((p) => ({ value: p, label: labels.position(p) })),
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        fullName: values.fullName.trim(),
        inGameName: values.inGameName.trim(),
        dateOfBirth: values.dateOfBirth || null,
        nationality: orNull(values.nationality),
        primaryPosition: (values.primaryPosition || null) as PlayerPosition | null,
        secondaryPosition: (values.secondaryPosition || null) as PlayerPosition | null,
        status: values.status,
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
      title={player ? t('teams.players.editTitle', { name: player.inGameName }) : t('teams.players.createTitle')}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="player-form" loading={pending}>
            {player ? t('common.save') : t('common.create')}
          </Button>
        </>
      }
    >
      <form id="player-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-row">
          <Input
            label={t('teams.fields.inGameName')}
            value={values.inGameName}
            maxLength={64}
            onChange={(e) => set('inGameName', e.target.value)}
            error={show(errors.inGameName)}
            autoComplete="off"
          />
          <Input
            label={t('teams.fields.fullName')}
            value={values.fullName}
            maxLength={200}
            onChange={(e) => set('fullName', e.target.value)}
            error={show(errors.fullName)}
          />
        </div>
        <div className="form-row">
          <Input
            type="date"
            label={t('teams.fields.dateOfBirth')}
            value={values.dateOfBirth}
            max={today}
            optional
            onChange={(e) => set('dateOfBirth', e.target.value)}
            error={show(errors.dateOfBirth)}
          />
          <Input
            label={t('teams.fields.nationality')}
            value={values.nationality}
            maxLength={64}
            optional
            onChange={(e) => set('nationality', e.target.value)}
          />
        </div>
        <div className="form-row">
          <Select
            label={t('teams.fields.primaryPosition')}
            value={values.primaryPosition}
            optional
            onChange={(e) => set('primaryPosition', e.target.value)}
            options={positionOptions}
          />
          <Select
            label={t('teams.fields.secondaryPosition')}
            value={values.secondaryPosition}
            optional
            onChange={(e) => set('secondaryPosition', e.target.value)}
            options={positionOptions}
          />
        </div>
        <Select
          label={t('fields.status')}
          value={values.status}
          onChange={(e) => set('status', e.target.value as PlayerStatus)}
          options={PLAYER_STATUSES.map((s) => ({ value: s, label: labels.playerStatus(s) }))}
        />
        {!player && <Alert tone="info">{t('teams.players.teamViaTransfer')}</Alert>}
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
