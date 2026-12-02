import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Input, Modal, Select, TextArea } from '@/components/ui';
import { usePlayer } from '../api';
import { useTeamLabels } from '../labels';
import {
  TRANSFER_CLEARS_TEAM,
  TRANSFER_NEEDS_TEAM,
  TRANSFER_TYPES,
  type PlayerDto,
  type TransferRequest,
  type TransferType,
} from '../types';
import { orNull, PlayerPicker, TeamPicker } from './shared';

interface Values {
  playerId: string;
  transferType: TransferType;
  newTeamId: string;
  joinedDate: string;
  leftDate: string;
  contractStartDate: string;
  contractEndDate: string;
  loanStartDate: string;
  loanEndDate: string;
  notes: string;
}

function initial(player: PlayerDto | null | undefined, teamId?: string): Values {
  return {
    playerId: player?.id ?? '',
    transferType: player?.currentTeamId ? 'Transfer' : 'Join',
    newTeamId: teamId && teamId !== player?.currentTeamId ? teamId : '',
    joinedDate: new Date().toISOString().slice(0, 10),
    leftDate: '',
    contractStartDate: '',
    contractEndDate: '',
    loanStartDate: '',
    loanEndDate: '',
    notes: '',
  };
}

/**
 * Records a player transfer (§13). Updates the player's current team only: season rosters and historical
 * lineups are never changed by a transfer.
 */
export function TransferFormModal({
  open,
  player,
  defaultTeamId,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** Fixed player (player detail page); otherwise a player picker is shown. */
  player?: PlayerDto | null;
  defaultTeamId?: string;
  onClose: () => void;
  onSubmit: (body: TransferRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const [values, setValues] = useState<Values>(() => initial(player, defaultTeamId));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(player, defaultTeamId));
      setSubmitted(false);
      setError(null);
    }
  }, [open, player, defaultTeamId]);

  const selected = usePlayer(player ? undefined : values.playerId || undefined);
  const current = player ?? selected.data ?? null;

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const type = values.transferType;
  const needsTeam = TRANSFER_NEEDS_TEAM.includes(type);
  const clearsTeam = TRANSFER_CLEARS_TEAM.includes(type);
  const showContract = type === 'Join' || type === 'Transfer';
  const showLoan = type === 'Loan' || type === 'LoanEnd';
  const showJoined = !clearsTeam;
  const showLeft = type !== 'Join' && type !== 'Loan';

  const errors = {
    playerId: !values.playerId ? t('validation.required') : undefined,
    newTeamId:
      needsTeam && !values.newTeamId
        ? t('teams.transfers.teamRequired')
        : values.newTeamId && current && values.newTeamId === current.currentTeamId && type !== 'LoanEnd'
          ? t('teams.transfers.sameTeam')
          : undefined,
    contract:
      showContract && values.contractStartDate && values.contractEndDate && values.contractStartDate > values.contractEndDate
        ? t('teams.validation.dateOrder')
        : undefined,
    loan: showLoan && values.loanStartDate && values.loanEndDate && values.loanStartDate > values.loanEndDate ? t('teams.validation.dateOrder') : undefined,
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
        playerId: values.playerId,
        transferType: type,
        newTeamId: clearsTeam ? null : values.newTeamId || null,
        joinedDate: showJoined ? values.joinedDate || null : null,
        leftDate: showLeft ? values.leftDate || null : null,
        contractStartDate: showContract ? values.contractStartDate || null : null,
        contractEndDate: showContract ? values.contractEndDate || null : null,
        loanStartDate: showLoan ? values.loanStartDate || null : null,
        loanEndDate: showLoan ? values.loanEndDate || null : null,
        notes: orNull(values.notes),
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
      title={player ? t('teams.transfers.createTitleFor', { name: player.inGameName }) : t('teams.transfers.createTitle')}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="transfer-form" loading={pending}>
            {t('teams.transfers.record')}
          </Button>
        </>
      }
    >
      <form id="transfer-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        {!player && (
          <PlayerPicker label={t('teams.fields.player')} value={values.playerId} onChange={(v) => set('playerId', v)} error={show(errors.playerId)} />
        )}
        {current && (
          <div className="subtle">
            {t('teams.transfers.currentTeam')}: <strong>{current.currentTeamName ?? t('teams.players.freeAgent')}</strong>
          </div>
        )}
        <div className="form-row">
          <Select
            label={t('teams.fields.transferType')}
            value={type}
            onChange={(e) => set('transferType', e.target.value as TransferType)}
            options={TRANSFER_TYPES.map((x) => ({ value: x, label: labels.transferType(x) }))}
            hint={t(`teams.transfers.typeHints.${type}`)}
          />
          {!clearsTeam && (
            <TeamPicker
              label={t('teams.fields.newTeam')}
              value={values.newTeamId}
              onChange={(v) => set('newTeamId', v)}
              allowNone={!needsTeam}
              optional={!needsTeam}
              error={show(errors.newTeamId)}
            />
          )}
        </div>
        <div className="form-row">
          {showJoined && (
            <Input type="date" label={t('teams.fields.joinedDate')} optional value={values.joinedDate} onChange={(e) => set('joinedDate', e.target.value)} />
          )}
          {showLeft && <Input type="date" label={t('teams.fields.leftDate')} optional value={values.leftDate} onChange={(e) => set('leftDate', e.target.value)} />}
        </div>
        {showContract && (
          <div className="form-row">
            <Input
              type="date"
              label={t('teams.fields.contractStartDate')}
              optional
              value={values.contractStartDate}
              onChange={(e) => set('contractStartDate', e.target.value)}
            />
            <Input
              type="date"
              label={t('teams.fields.contractEndDate')}
              optional
              value={values.contractEndDate}
              min={values.contractStartDate || undefined}
              onChange={(e) => set('contractEndDate', e.target.value)}
              error={show(errors.contract)}
            />
          </div>
        )}
        {showLoan && (
          <div className="form-row">
            <Input type="date" label={t('teams.fields.loanStartDate')} optional value={values.loanStartDate} onChange={(e) => set('loanStartDate', e.target.value)} />
            <Input
              type="date"
              label={t('teams.fields.loanEndDate')}
              optional
              value={values.loanEndDate}
              min={values.loanStartDate || undefined}
              onChange={(e) => set('loanEndDate', e.target.value)}
              error={show(errors.loan)}
            />
          </div>
        )}
        <TextArea label={t('teams.fields.notes')} optional rows={2} maxLength={2000} value={values.notes} onChange={(e) => set('notes', e.target.value)} />
        <Alert tone="info">{t('teams.transfers.rosterNotice')}</Alert>
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
