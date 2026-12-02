import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, Modal, Tabs } from '@/components/ui';
import { useFormat, useLabels } from '@/i18n/helpers';
import type { AuditLogDto } from './api';
import { asUtc, displayValue, keyDiff, parseValue, pretty } from './diff';
import { actionKey } from './hooks';

/** One audit entry: who/when/where, reason, and old vs new values (key diff or pretty-printed JSON). */
export function AuditDetailModal({
  entry,
  actorName,
  onClose,
  onFilterEntity,
  onFilterMatch,
  onFilterActor,
}: {
  entry: AuditLogDto | null;
  actorName: (id: string | null | undefined) => string | null;
  onClose: () => void;
  onFilterEntity: (entry: AuditLogDto) => void;
  onFilterMatch: (matchId: string) => void;
  onFilterActor: (actorUserId: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useLabels();
  if (!entry) return null;
  const a = entry;
  const actor = actorName(a.actorUserId);

  const id = (value: string | null): ReactNode => (value ? <span className="mono">{value}</span> : <span className="subtle">—</span>);

  return (
    <Modal
      open
      size="lg"
      dismissOnOverlay
      title={t('audit.detail.title', { id: a.id })}
      onClose={onClose}
      footer={
        <>
          {a.entityId && (
            <Button size="sm" icon="search" onClick={() => onFilterEntity(a)}>
              {t('audit.detail.filterEntity')}
            </Button>
          )}
          {a.matchId && (
            <Button size="sm" icon="search" onClick={() => onFilterMatch(a.matchId!)}>
              {t('audit.detail.filterMatch')}
            </Button>
          )}
          {a.actorUserId && (
            <Button size="sm" icon="search" onClick={() => onFilterActor(a.actorUserId!)}>
              {t('audit.detail.filterActor')}
            </Button>
          )}
          <div className="grow" />
          <Button onClick={onClose}>{t('common.close')}</Button>
        </>
      }
    >
      <div className="stack">
        <dl className="kv">
          <dt>{t('audit.columns.timestamp')}</dt>
          <dd>{fmt.dateTime(asUtc(a.timestamp))}</dd>
          <dt>{t('audit.columns.action')}</dt>
          <dd>
            {t(actionKey(a.action), { defaultValue: a.action })} <span className="mono subtle">({a.action})</span>
          </dd>
          <dt>{t('audit.detail.entityType')}</dt>
          <dd>{a.entityType}</dd>
          <dt>{t('audit.detail.entityId')}</dt>
          <dd>{id(a.entityId)}</dd>
          <dt>{t('audit.columns.actor')}</dt>
          <dd>
            {a.actorUserId ? (
              <>
                {actor && <>{actor} · </>}
                <span className="mono">{a.actorUserId}</span>
              </>
            ) : (
              t('audit.system')
            )}
          </dd>
          <dt>{t('audit.detail.actorRole')}</dt>
          <dd>{a.actorRole ? labels.role(a.actorRole) : <span className="subtle">—</span>}</dd>
          <dt>{t('audit.columns.reason')}</dt>
          <dd>{a.reason ? <span className="audit-reason-full">{a.reason}</span> : <span className="subtle">{t('audit.detail.noReason')}</span>}</dd>
          <dt>{t('audit.detail.tournamentId')}</dt>
          <dd>{id(a.tournamentId)}</dd>
          <dt>{t('audit.detail.matchId')}</dt>
          <dd>{id(a.matchId)}</dd>
          <dt>{t('audit.detail.gameId')}</dt>
          <dd>{id(a.gameId)}</dd>
          <dt>{t('audit.detail.sessionId')}</dt>
          <dd>{id(a.sessionId)}</dd>
          <dt>{t('audit.detail.deviceId')}</dt>
          <dd>{id(a.deviceId)}</dd>
          <dt>{t('audit.detail.ipAddress')}</dt>
          <dd>{id(a.ipAddress)}</dd>
          <dt>{t('audit.detail.correlationId')}</dt>
          <dd>{id(a.correlationId)}</dd>
        </dl>
        <ValuesDiff key={a.id} oldValue={a.oldValue} newValue={a.newValue} />
      </div>
    </Modal>
  );
}

function ValuesDiff({ oldValue, newValue }: { oldValue: string | null; newValue: string | null }) {
  const { t } = useTranslation();
  const oldP = parseValue(oldValue);
  const newP = parseValue(newValue);
  const rows = keyDiff(oldP, newP);
  const [view, setView] = useState<'diff' | 'raw'>(rows ? 'diff' : 'raw');
  const [changedOnly, setChangedOnly] = useState(false);

  if (oldP.kind === 'empty' && newP.kind === 'empty') {
    return <Alert tone="info">{t('audit.detail.noValues')}</Alert>;
  }

  const changedCount = rows?.filter((r) => r.changed).length ?? 0;
  const shown = rows?.filter((r) => !changedOnly || r.changed) ?? [];

  return (
    <section className="stack-sm">
      <div className="row-between">
        <h3 className="audit-section-title">{t('audit.detail.values')}</h3>
        {rows && (
          <div className="row">
            {view === 'diff' && (
              <Checkbox label={t('audit.detail.changedOnly')} checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
            )}
            <Tabs
              items={[
                { id: 'diff', label: t('audit.detail.viewDiff') },
                { id: 'raw', label: t('audit.detail.viewRaw') },
              ]}
              value={view}
              onChange={(v) => setView(v as 'diff' | 'raw')}
            />
          </div>
        )}
      </div>
      {view === 'diff' && rows ? (
        <>
          <div className="subtle">{t('audit.detail.changedKeys', { count: changedCount, total: rows.length })}</div>
          <div className="table-wrap">
            <table className="table audit-diff">
              <thead>
                <tr>
                  <th scope="col">{t('audit.detail.key')}</th>
                  <th scope="col">{t('audit.detail.oldValue')}</th>
                  <th scope="col">{t('audit.detail.newValue')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} className={r.changed ? 'audit-diff__row--changed' : undefined}>
                    <th scope="row" className="mono">
                      {r.key}
                    </th>
                    <td className={r.changed && r.hasOld ? 'audit-diff__old' : undefined}>
                      {r.hasOld ? <pre>{displayValue(r.oldValue)}</pre> : <span className="subtle">{t('audit.detail.absent')}</span>}
                    </td>
                    <td className={r.changed && r.hasNew ? 'audit-diff__new' : undefined}>
                      {r.hasNew ? <pre>{displayValue(r.newValue)}</pre> : <span className="subtle">{t('audit.detail.absent')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="audit-raw">
          <div>
            <div className="audit-raw__title">{t('audit.detail.oldValue')}</div>
            {oldP.kind === 'empty' ? <div className="subtle">{t('audit.detail.empty')}</div> : <pre>{pretty(oldP)}</pre>}
          </div>
          <div>
            <div className="audit-raw__title">{t('audit.detail.newValue')}</div>
            {newP.kind === 'empty' ? <div className="subtle">{t('audit.detail.empty')}</div> : <pre>{pretty(newP)}</pre>}
          </div>
        </div>
      )}
    </section>
  );
}
