import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  BadgeList,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Tabs,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { isApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, competitionKeys, useCompetitionMutation, useCompetitionRealtime, useStageCompetitionSettings, useStandings } from './api';
import { MatchLink } from './components/MatchLink';
import { ScopeSelector, useScopeData, useScopeParams } from './components/ScopeSelector';
import { TieBreakModal } from './components/TieBreakModal';
import { useCompetitionLabels } from './labels';
import { AdjustmentsPanel } from './standings/AdjustmentsPanel';
import { ExplanationModal } from './standings/ExplanationModal';
import { ManualRankModal } from './standings/ManualRankModal';
import { PublicationsPanel } from './standings/PublicationsPanel';
import { PublishModal } from './standings/PublishModal';
import { QualificationModal } from './standings/QualificationModal';
import { StageSettingsPanel } from './standings/StageSettingsPanel';
import { StandingsTable } from './standings/StandingsTable';
import type { StandingRowDto, StandingsScope } from './types';
import './competition.css';

type Dialog = 'manual' | 'publish' | 'qualification' | 'restoreAll' | 'tieBreak' | null;

/** Standings, Ranking Explanation, Manual Ranking, publication, qualification and point adjustments (§32–§34). */
export default function StandingsPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const errorText = useErrorText();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  useCompetitionRealtime({ notify: true });

  const scope = useScopeParams();
  const data = useScopeData(scope);
  const standingsScope: StandingsScope | null = scope.seasonId
    ? { seasonId: scope.seasonId, stageId: scope.stageId ?? null, groupId: scope.stageId ? scope.groupId ?? null : null }
    : null;
  const query = useStandings(standingsScope);
  const table = query.data;
  const stageSettings = useStageCompetitionSettings(scope.stageId);

  const [tab, setTab] = useState('publications');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [explain, setExplain] = useState<StandingRowDto | null>(null);
  const [restoreRow, setRestoreRow] = useState<StandingRowDto | null>(null);
  const [createdMatch, setCreatedMatch] = useState<string | null>(null);

  const can = {
    recalc: hasPermission(Permissions.CompetitionManage),
    manual: hasPermission(Permissions.StandingsManualRank),
    restore: hasPermission(Permissions.StandingsRestoreAutomaticRank),
    publish: hasPermission(Permissions.StandingsPublish),
    qualification: hasPermission(Permissions.StandingsManageQualification),
    tieBreak: hasPermission(Permissions.MatchesCreateTieBreak),
  };
  const anyAction = Object.values(can).some(Boolean);

  const recalc = useCompetitionMutation((s: StandingsScope) => competitionApi.recalculate(s));
  const restore = useCompetitionMutation(({ teamIds, reason }: { teamIds: string[] | null; reason: string }) =>
    competitionApi.restoreAutomaticRank(table!.id!, { teamIds, reason, expectedVersion: table!.version }),
  );

  const activeTab = tab === 'settings' && !scope.stageId ? 'publications' : tab;
  const reload = () => queryClient.invalidateQueries({ queryKey: competitionKeys.all });
  const persisted = !!table?.isPersisted && !!table.id;
  const hasManual = !!table?.rows.some((r) => r.manualRank !== null);

  const onRecalculate = async () => {
    if (!standingsScope) return;
    try {
      await recalc.mutateAsync(standingsScope);
      toast.success(t('competition.standings.recalculated'));
    } catch (e) {
      toast.error(`${t('competition.standings.recalculateFailed')}: ${errorText(e)}`);
    }
  };

  const restoreConfirm = async (reason: string) => {
    try {
      await restore.mutateAsync({ teamIds: restoreRow ? [restoreRow.teamId] : null, reason });
      toast.success(t('competition.standings.restored'));
    } catch (e) {
      if (isApiError(e) && e.isConflict) await reload();
      throw e;
    }
  };

  const scopeLabel = [data.season?.name, data.stage?.name, scope.stageId ? data.group?.name : undefined].filter(Boolean).join(' · ');

  return (
    <div className="page comp-page">
      <PageHeader title={t('nav.standings')} subtitle={t('modules.standings')} />
      <Card>
        <ScopeSelector scope={scope} allowSeasonScope showGroups />
      </Card>

      {!scope.seasonId ? (
        <EmptyState icon="chart" title={t('competition.scope.emptyTitle')} description={t('competition.scope.emptyDescription')} />
      ) : (
        <>
          <Card
            title={scopeLabel || t('competition.standings.title')}
            subtitle={
              table && (
                <BadgeList>
                  {table.isPersisted ? (
                    <Badge tone="neutral">{t('competition.standings.version', { version: table.version })}</Badge>
                  ) : (
                    <Badge tone="info">{t('competition.standings.live')}</Badge>
                  )}
                  {table.isPublished ? (
                    <Badge tone="success">
                      {t('competition.standings.published', { version: table.publishedVersion, at: fmt.dateTime(table.publishedAt) })}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">{t('competition.standings.notPublished')}</Badge>
                  )}
                  <Badge tone={table.scopeCompleted ? 'success' : 'neutral'}>
                    {table.scopeCompleted ? t('competition.standings.scopeCompleted') : t('competition.standings.scopeOpen')}
                  </Badge>
                  {table.hasPendingTieBreak && <Badge tone="danger">{t('competition.standings.pendingTieBreak')}</Badge>}
                  {table.hasRankWarning && <Badge tone="warning">{t('competition.standings.rankWarning')}</Badge>}
                  {!table.towerDataComplete && <Badge tone="warning">{t('competition.standings.towerIncompleteShort')}</Badge>}
                  {table.calculatedAt && <span className="subtle">{t('competition.standings.calculatedAt', { at: fmt.dateTime(table.calculatedAt) })}</span>}
                </BadgeList>
              )
            }
            actions={
              anyAction && (
                <>
                  {can.recalc && (
                    <Button size="sm" icon="refresh" loading={recalc.isPending} onClick={() => void onRecalculate()}>
                      {t('competition.standings.recalculate')}
                    </Button>
                  )}
                  {can.manual && (
                    <Button size="sm" icon="edit" disabled={!persisted || !table?.rows.length} onClick={() => setDialog('manual')}>
                      {t('competition.standings.manualRank')}
                    </Button>
                  )}
                  {can.restore && hasManual && (
                    <Button size="sm" variant="ghost" icon="refresh" disabled={!persisted} onClick={() => setDialog('restoreAll')}>
                      {t('competition.standings.restoreAll')}
                    </Button>
                  )}
                  {can.qualification && (
                    <Button size="sm" icon="flag" disabled={!persisted || !table?.rows.length} onClick={() => setDialog('qualification')}>
                      {t('competition.standings.qualification')}
                    </Button>
                  )}
                  {can.tieBreak && table?.hasPendingTieBreak && (
                    <Button size="sm" icon="sword" disabled={!persisted} onClick={() => setDialog('tieBreak')}>
                      {t('competition.tieBreak.create')}
                    </Button>
                  )}
                  {can.publish && (
                    <Button size="sm" variant="primary" icon="broadcast" disabled={!persisted || !table?.rows.length} onClick={() => setDialog('publish')}>
                      {t('competition.standings.publish')}
                    </Button>
                  )}
                </>
              )
            }
            flush
          >
            <div className="comp-alerts">
              {!anyAction && <Alert tone="info">{t('competition.standings.readOnly')}</Alert>}
              {table && !table.isPersisted && anyAction && <Alert tone="info">{t('competition.standings.liveHint')}</Alert>}
              {table?.warnings
                .filter((w, i, all) => all.findIndex((x) => x.code === w.code) === i)
                .map((w) => (
                  <Alert key={w.code} tone={w.code === 'PENDING_TIE_BREAK' ? 'danger' : 'warning'}>
                    {labels.warning(w.code)}
                    {(() => {
                      const n = table.warnings.filter((x) => x.code === w.code).length;
                      return n > 1 ? ` (${n})` : '';
                    })()}
                  </Alert>
                ))}
              {createdMatch && (
                <Alert tone="success">
                  {t('competition.tieBreak.created')} <MatchLink matchId={createdMatch} label={t('competition.tieBreak.openMatch')} />
                </Alert>
              )}
            </div>
            <StandingsTable
              table={table}
              loading={query.isLoading}
              error={query.error}
              onRetry={() => void query.refetch()}
              onExplain={setExplain}
              onRestoreRank={can.restore && persisted ? setRestoreRow : undefined}
            />
            {table?.ranking && (
              <p className="subtle comp-footnote">
                {t('competition.standings.config', {
                  mode: labels.pointsMode(table.ranking.mode),
                  order: table.ranking.tieBreakers.map(labels.criterion).join(' → ') || t('common.none'),
                })}
              </p>
            )}
          </Card>

          {table && (
            <Card flush>
              <Tabs
                value={activeTab}
                onChange={setTab}
                items={[
                  { id: 'publications', label: t('competition.publications.title') },
                  { id: 'adjustments', label: t('competition.adjustments.title') },
                  ...(scope.stageId ? [{ id: 'settings', label: t('competition.stageSettings.title') }] : []),
                ]}
              />
              <div className="comp-tab-body">
                {activeTab === 'publications' && <PublicationsPanel table={table} />}
                {activeTab === 'adjustments' && <AdjustmentsPanel seasonId={scope.seasonId} stages={data.stages} stageId={scope.stageId} />}
                {activeTab === 'settings' && scope.stageId && <StageSettingsPanel stageId={scope.stageId} stageType={data.stage?.type} />}
              </div>
            </Card>
          )}
        </>
      )}

      <ExplanationModal row={explain ? table?.rows.find((r) => r.teamId === explain.teamId) ?? explain : null} table={table} onClose={() => setExplain(null)} />
      {table && persisted && (
        <>
          <ManualRankModal
            open={dialog === 'manual'}
            table={table}
            onClose={() => setDialog(null)}
            onConflict={reload}
            onSaved={(r) => {
              void reload();
              toast.success(t('competition.manualRank.saved'));
              r.warnings.forEach((w) => toast.warning(labels.warning(w)));
            }}
          />
          <PublishModal
            open={dialog === 'publish'}
            table={table}
            onClose={() => setDialog(null)}
            onConflict={reload}
            onDone={(p) => {
              void reload();
              toast.success(t('competition.publish.done', { version: p.publishedVersion }));
            }}
          />
          <QualificationModal
            open={dialog === 'qualification'}
            table={table}
            qualifiedCount={stageSettings.data?.qualifiedCount}
            onClose={() => setDialog(null)}
            onConflict={reload}
            onDone={() => {
              void reload();
              toast.success(t('competition.qualification.saved'));
            }}
          />
          <TieBreakModal
            open={dialog === 'tieBreak'}
            table={table}
            onClose={() => setDialog(null)}
            onCreated={(id) => {
              setCreatedMatch(id);
              void reload();
              void queryClient.invalidateQueries({ queryKey: ['matches'] });
              toast.success(t('competition.tieBreak.created'));
            }}
          />
          <ConfirmDialog
            open={dialog === 'restoreAll' || !!restoreRow}
            title={t('competition.standings.restoreTitle')}
            message={
              restoreRow
                ? t('competition.standings.restoreOneMessage', { team: restoreRow.team.shortName ?? restoreRow.team.code ?? '' })
                : t('competition.standings.restoreAllMessage')
            }
            confirmLabel={t('competition.standings.restoreConfirm')}
            onConfirm={restoreConfirm}
            onClose={() => {
              setDialog(null);
              setRestoreRow(null);
            }}
          />
        </>
      )}
    </div>
  );
}
