import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, DataTable, EmptyState, type Column } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { useTeamLabels } from '../labels';
import type { TransferDto } from '../types';
import { asUtc, useDateFormat } from './shared';

/** Transfer history table (§13): previous → new team, type, dates, notes. */
export function TransfersTable({
  rows,
  loading,
  error,
  onRetry,
  hidePlayer,
}: {
  rows: TransferDto[] | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  hidePlayer?: boolean;
}) {
  const { t } = useTranslation();
  const labels = useTeamLabels();
  const fmt = useFormat();
  const date = useDateFormat();

  const range = (a: string | null, b: string | null) => (a || b ? `${a ? date(a) : '…'} → ${b ? date(b) : '…'}` : null);

  const columns: Column<TransferDto>[] = [
    ...(hidePlayer
      ? []
      : [
          {
            key: 'player',
            header: t('teams.fields.player'),
            sortValue: (r: TransferDto) => r.playerName,
            render: (r: TransferDto) => <Link to={`/teams/players/${r.playerId}`}>{r.playerName}</Link>,
          },
        ]),
    {
      key: 'type',
      header: t('teams.fields.transferType'),
      sortValue: (r) => labels.transferType(r.transferType),
      render: (r) => <Badge tone="info">{labels.transferType(r.transferType)}</Badge>,
    },
    {
      key: 'move',
      header: t('teams.transfers.movement'),
      sortValue: (r) => `${r.previousTeamId ? r.previousTeamName : t('teams.players.freeAgent')} → ${r.newTeamId ? r.newTeamName : t('teams.players.freeAgent')}`,
      render: (r) => (
        <span className="nowrap">
          {r.previousTeamId ? <Link to={`/teams/${r.previousTeamId}`}>{r.previousTeamName}</Link> : <span className="muted">{t('teams.players.freeAgent')}</span>}
          {' → '}
          {r.newTeamId ? <Link to={`/teams/${r.newTeamId}`}>{r.newTeamName}</Link> : <span className="muted">{t('teams.players.freeAgent')}</span>}
        </span>
      ),
    },
    {
      key: 'dates',
      header: t('teams.transfers.dates'),
      sortValue: (r) => r.joinedDate || r.leftDate || r.contractStartDate || r.contractEndDate || r.loanStartDate || r.loanEndDate,
      render: (r) => {
        const items = [
          r.joinedDate && `${t('teams.fields.joinedDate')}: ${date(r.joinedDate)}`,
          r.leftDate && `${t('teams.fields.leftDate')}: ${date(r.leftDate)}`,
          range(r.contractStartDate, r.contractEndDate) && `${t('teams.transfers.contract')}: ${range(r.contractStartDate, r.contractEndDate)}`,
          range(r.loanStartDate, r.loanEndDate) && `${t('teams.transfers.loan')}: ${range(r.loanStartDate, r.loanEndDate)}`,
        ].filter(Boolean);
        return items.length ? (
          <div className="stack-xs">
            {items.map((x) => (
              <span key={x as string} className="table__cell-sub">
                {x}
              </span>
            ))}
          </div>
        ) : (
          <span className="muted">—</span>
        );
      },
    },
    { key: 'notes', header: t('teams.fields.notes'), render: (r) => r.notes ?? <span className="muted">—</span> },
    { key: 'createdAt', header: t('teams.transfers.recordedAt'), className: 'nowrap', render: (r) => fmt.dateTime(asUtc(r.createdAt)) },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={<EmptyState icon="sync" title={t('teams.transfers.empty')} />}
    />
  );
}
