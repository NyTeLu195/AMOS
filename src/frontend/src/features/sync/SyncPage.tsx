import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, type BadgeTone } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { useSyncStatus } from './api';
import { CloudPanel } from './components/CloudPanel';
import { ConflictsPanel } from './components/ConflictsPanel';
import { LocalPanel } from './components/LocalPanel';
import { Stat } from './components/shared';
import type { SyncStatusDto } from './types';
import './sync.css';

const ROLE_TONE: Record<string, BadgeTone> = { Standalone: 'neutral', Cloud: 'primary', Local: 'info' };

/** Synchronization Management (§45.5, Admin workspace). Adapts to the server role returned by GET /api/sync/status. */
export default function SyncPage() {
  const { t } = useTranslation();
  const status = useSyncStatus();

  const header = (
    <PageHeader
      title={t('nav.dataSync')}
      subtitle={t('sync.subtitle')}
      actions={
        <>
          <span className="subtle">{t('sync.autoRefresh')}</span>
          <Button icon="refresh" onClick={() => void status.refetch()} loading={status.isFetching && !status.isLoading}>
            {t('common.refresh')}
          </Button>
        </>
      }
    />
  );

  if (!status.data) {
    return (
      <div className="page">
        {header}
        {status.error ? <ErrorState error={status.error} onRetry={() => void status.refetch()} /> : <LoadingState />}
      </div>
    );
  }

  const s = status.data;
  return (
    <div className="page">
      {header}
      <StatusHeader status={s} />
      {s.role === 'Standalone' ? (
        <Card>
          <EmptyState icon="info" title={t('sync.standalone.title')} description={t('sync.standalone.description')} />
        </Card>
      ) : (
        <>
          {s.role === 'Local' && <LocalPanel status={s} />}
          {s.role === 'Cloud' && <CloudPanel status={s} />}
          <ConflictsPanel status={s} />
        </>
      )}
    </div>
  );
}

function StatusHeader({ status }: { status: SyncStatusDto }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  return (
    <Card
      title={
        <span className="row">
          <span>{t('sync.header.title')}</span>
          <Badge tone={ROLE_TONE[status.role] ?? 'neutral'} dot>
            {t(`sync.role.${status.role}`, { defaultValue: status.role })}
          </Badge>
        </span>
      }
      subtitle={t(`sync.roleHint.${status.role}`, { defaultValue: '' })}
    >
      <div className="sync-header">
        {status.role !== 'Standalone' && (
          <div className="sync-stats">
            <Stat label={t('sync.header.sequence')} value={<span className="mono">#{status.sequence}</span>} />
            <Stat
              label={t('sync.header.pendingConflicts')}
              value={fmt.number(status.pendingConflicts)}
              tone={status.pendingConflicts > 0 ? 'danger' : undefined}
            />
          </div>
        )}
        <dl className="kv">
          <dt>{t('sync.header.role')}</dt>
          <dd>{t(`sync.role.${status.role}`, { defaultValue: status.role })}</dd>
          <dt>{t('sync.header.nodeId')}</dt>
          <dd className="mono">{status.nodeId}</dd>
          <dt>{t('sync.header.serverTime')}</dt>
          <dd>{fmt.dateTime(status.serverTime)}</dd>
          {status.role === 'Cloud' && (
            <>
              <dt>{t('sync.header.staleAfter')}</dt>
              <dd>{t('sync.header.staleAfterValue', { seconds: status.staleAfterSeconds })}</dd>
            </>
          )}
        </dl>
      </div>
    </Card>
  );
}
