import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, DataTable, Modal, type Column } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { usePublications } from '../api';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, useCompetitionLabels } from '../labels';
import type { PublicationDto, StandingsTableDto, TeamRef } from '../types';

/** Publication history (immutable snapshots of every Official Rank publication, §34). */
export function PublicationsPanel({ table }: { table: StandingsTableDto }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useCompetitionLabels();
  const query = usePublications(table.isPersisted ? table.id : null);
  const [open, setOpen] = useState<PublicationDto | null>(null);
  const teams = useMemo(() => new Map<string, TeamRef>(table.rows.map((r) => [r.teamId, r.team])), [table.rows]);

  if (!table.isPersisted) return <p className="muted">{t('competition.publications.notPersisted')}</p>;

  const columns: Column<PublicationDto>[] = [
    {
      key: 'version',
      header: t('competition.publications.version'),
      render: (p) => (
        <span>
          v{p.version}
          {p.version === table.publishedVersion && (
            <>
              {' '}
              <Badge tone="success">{t('competition.publications.current')}</Badge>
            </>
          )}
        </span>
      ),
    },
    { key: 'at', header: t('competition.publications.publishedAt'), className: 'nowrap', render: (p) => fmt.dateTime(p.publishedAt), sortValue: (p) => p.publishedAt },
    {
      key: 'mode',
      header: t('competition.publications.mode'),
      sortValue: (p) => (p.isAutomatic ? t('competition.publications.automatic') : t('competition.publications.manual')),
      render: (p) => <Badge tone={p.isAutomatic ? 'info' : 'primary'}>{p.isAutomatic ? t('competition.publications.automatic') : t('competition.publications.manual')}</Badge>,
    },
    { key: 'reason', header: t('ui.confirmDialog.reasonLabel'), render: (p) => p.reason ?? <span className="subtle">—</span> },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (p) => (
        <Button size="sm" variant="ghost" icon="eye" onClick={() => setOpen(p)}>
          {t('common.details')}
        </Button>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={query.data}
        rowKey={(p) => p.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={t('competition.publications.empty')}
      />
      <Modal
        open={!!open}
        size="lg"
        dismissOnOverlay
        title={open ? t('competition.publications.snapshotTitle', { version: open.version }) : ''}
        onClose={() => setOpen(null)}
        footer={<Button onClick={() => setOpen(null)}>{t('common.close')}</Button>}
      >
        {open && (
          <div className="stack-sm">
            <p className="muted">
              {fmt.dateTime(open.publishedAt)} · {open.isAutomatic ? t('competition.publications.automatic') : t('competition.publications.manual')}
              {open.reason ? ` · ${open.reason}` : ''}
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th className="num">{t('competition.standings.columnsLong.official')}</th>
                    <th>{t('competition.standings.columns.team')}</th>
                    <th className="num">{t('competition.standings.columnsLong.calc')}</th>
                    <th className="num">{t('competition.standings.columnsLong.pts')}</th>
                    <th className="num">{t('competition.standings.columnsLong.w')}</th>
                    <th className="num">{t('competition.standings.columnsLong.gd')}</th>
                    <th>{t('competition.standings.columns.qualification')}</th>
                  </tr>
                </thead>
                <tbody>
                  {open.rows.map((r) => (
                    <tr key={r.teamId}>
                      <td className="num">
                        {r.officialRank}
                        {r.isManual && <span className="table__cell-sub">{t('competition.standings.officialManual')}</span>}
                      </td>
                      <td>
                        <TeamCell team={teams.get(r.teamId) ?? { teamId: r.teamId, code: null, shortName: null, logoPath: null }} />
                      </td>
                      <td className="num">{r.calculatedRank}</td>
                      <td className="num">{fmt.number(r.rankingPoints)}</td>
                      <td className="num">{r.matchesWon}</td>
                      <td className="num">{r.gameDifference}</td>
                      <td>
                        <Badge tone={QUALIFICATION_TONE[r.qualificationStatus] ?? 'neutral'}>{labels.qualification(r.qualificationStatus)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
