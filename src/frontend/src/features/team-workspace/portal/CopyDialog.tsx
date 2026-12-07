import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { Alert, Button, Checkbox, EmptyState, ErrorAlert, LoadingState, Modal, Select } from '@/components/ui';
import { prematchKeys, teamPortalApi, usePreMatchMutation } from '@/features/prematch/api';
import { AreaChips, ItemStatusBadge, ItemThumbs } from '@/features/prematch/components';
import type { CopyItemsResult } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';

/**
 * Copies items of a previous match of the team as drafts (ADR-055). Areas are matched by name at this match's venue;
 * areas that do not exist here are left out and listed; items with a name already used in this match are skipped.
 */
export function CopyDialog({ matchId, onClose }: { matchId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const fmt = useFormat();
  const sources = useQuery({ queryKey: prematchKeys.copySources(matchId), queryFn: () => teamPortalApi.copySources(matchId) });
  const [sourceId, setSourceId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<CopyItemsResult | null>(null);
  const copy = usePreMatchMutation(() => teamPortalApi.copyItems(matchId, sourceId, picked));

  const list = sources.data ?? [];
  const source = list.find((s) => s.matchId === sourceId);

  useEffect(() => {
    if (!sourceId && list.length > 0) setSourceId(list[0].matchId);
  }, [list, sourceId]);
  useEffect(() => {
    setPicked(source ? source.items.map((i) => i.id) : []);
  }, [source]);

  if (result) {
    return (
      <Modal open title={t('prematch.portal.copy.title')} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{t('common.close')}</Button>}>
        <div className="stack">
          <Alert tone="success">{t('prematch.portal.copy.done', { count: result.copied })}</Alert>
          {result.skipped.length > 0 && <Alert tone="info">{t('prematch.portal.copy.skipped', { names: result.skipped.join(', ') })}</Alert>}
          {result.droppedAreas.length > 0 && (
            <Alert tone="warning">
              {t('prematch.portal.copy.dropped')}
              <ul>
                {result.droppedAreas.map((d) => (
                  <li key={d.item}>
                    <strong>{d.item}</strong>: {d.areas.join(', ')}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <p className="subtle">{t('prematch.portal.copy.draftHint')}</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      size="lg"
      busy={copy.isPending}
      title={t('prematch.portal.copy.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={copy.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            icon="copy"
            disabled={picked.length === 0}
            loading={copy.isPending}
            onClick={() => copy.mutate(undefined, { onSuccess: (r) => setResult(r) })}
          >
            {t('prematch.portal.copy.action', { count: picked.length })}
          </Button>
        </>
      }
    >
      {sources.isLoading ? (
        <LoadingState />
      ) : sources.error ? (
        <ErrorAlert error={sources.error} />
      ) : list.length === 0 ? (
        <EmptyState icon="package" title={t('prematch.portal.copy.none')} />
      ) : (
        <div className="stack">
          <ErrorAlert error={copy.error} />
          <Select
            label={t('prematch.portal.copy.source')}
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            options={list.map((s) => ({
              value: s.matchId,
              label: [s.code, t('prematch.portal.vsName', { name: s.opponentName }), s.scheduledStartTime ? fmt.dateTime(s.scheduledStartTime) : null, s.venueName ? localName({ name: s.venueName, nameEn: s.venueNameEn }) : null]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
          {source && (
            <>
              <Checkbox
                label={t('prematch.portal.copy.all', { count: source.items.length })}
                checked={picked.length === source.items.length}
                onChange={(e) => setPicked(e.target.checked ? source.items.map((i) => i.id) : [])}
              />
              <ul className="tp-items tp-items--compact">
                {source.items.map((i) => (
                  <li key={i.id} className="tp-item">
                    <div className="tp-item__select">
                      <Checkbox
                        label={<span className="sr-only">{i.name}</span>}
                        checked={picked.includes(i.id)}
                        onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, i.id] : cur.filter((x) => x !== i.id)))}
                      />
                    </div>
                    <ItemThumbs images={i.images.slice(0, 1)} size={44} />
                    <div className="tp-item__body">
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{i.name}</strong>
                        <span className="muted">× {i.quantity}</span>
                        <ItemStatusBadge status={i.status} />
                      </div>
                      <AreaChips areas={i.areas} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
