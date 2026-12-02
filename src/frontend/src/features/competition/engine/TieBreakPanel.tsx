import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorState, LoadingState, Select, useToast } from '@/components/ui';
import type { GroupDto } from '@/features/tournaments/types';
import { useStandings } from '../api';
import { MatchLink } from '../components/MatchLink';
import { TeamCell } from '../components/TeamCell';
import { TieBreakModal, pendingTieGroups } from '../components/TieBreakModal';

/** Pending tie-breaks of the stage (or one group) and manual creation of a TieBreak match (Matches.CreateTieBreak). */
export function TieBreakPanel({ seasonId, stageId, groups }: { seasonId: string; stageId: string; groups: GroupDto[] }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [groupId, setGroupId] = useState('');
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const query = useStandings({ seasonId, stageId, groupId: groupId || null });
  const table = query.data;
  const ties = pendingTieGroups(table);

  return (
    <div className="stack">
      <p className="muted">{t('competition.tieBreak.intro')}</p>
      {groups.length > 0 && (
        <div className="toolbar">
          <Select
            label={t('competition.scope.group')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            options={[{ value: '', label: t('competition.scope.wholeStage') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        </div>
      )}
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !table?.isPersisted ? (
        <Alert tone="info">{t('competition.tieBreak.notPersisted')}</Alert>
      ) : ties.size === 0 ? (
        <Alert tone="success">{t('competition.tieBreak.noPending')}</Alert>
      ) : (
        <div className="stack-sm">
          {[...ties.entries()].map(([g, rows]) => (
            <div key={g} className="comp-group-box">
              <div className="row-between">
                <strong>{t('competition.standings.tieGroup', { group: g })}</strong>
                <span className="subtle">{t('competition.tieBreak.sharedRank', { rank: rows[0]?.calculatedRank })}</span>
              </div>
              <div className="comp-chips">
                {rows.map((r) => (
                  <TeamCell key={r.teamId} team={r.team} size={20} />
                ))}
              </div>
            </div>
          ))}
          <div className="row">
            <Button variant="primary" icon="sword" onClick={() => setOpen(true)}>
              {t('competition.tieBreak.create')}
            </Button>
          </div>
        </div>
      )}
      {created && (
        <Alert tone="success">
          {t('competition.tieBreak.created')} <MatchLink matchId={created} label={t('competition.tieBreak.openMatch')} />
        </Alert>
      )}
      {table?.isPersisted && (
        <TieBreakModal
          open={open}
          table={table}
          onClose={() => setOpen(false)}
          onCreated={(id) => {
            setCreated(id);
            toast.success(t('competition.tieBreak.created'));
          }}
        />
      )}
    </div>
  );
}
