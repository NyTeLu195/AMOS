import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bilingualName } from '@/features/prematch/names';
import { Alert, Button, Checkbox, Icon, Modal, Select } from '@/components/ui';
import { ITEM_IMAGE_PATH } from '@/features/prematch/api';
import type { AreaRef, ItemDto, PreMatchCard } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';
import { useProtectedFileUrl } from '@/lib/api/useProtectedFile';
import { approvedForArea } from './logic';

/** Class on <body> while the dialog is open: the print stylesheet then prints only the sheets (item-review.css). */
const PRINT_MODE = 'ir-print-mode';

/**
 * Checklist per area for the area staff: the approved items allowed in the area, grouped by team. The dialog shows the
 * sheets as a preview; printing hides everything else (one page per area).
 */
export function PrintDialog({ match, items, areas, onClose }: { match: PreMatchCard; items: ItemDto[]; areas: AreaRef[]; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [areaId, setAreaId] = useState('');
  const [photos, setPhotos] = useState(true);
  const [printedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    document.body.classList.add(PRINT_MODE);
    return () => document.body.classList.remove(PRINT_MODE);
  }, []);

  // Every active area (an empty sheet says so) plus inactive ones that still have approved items.
  const printable = useMemo(() => areas.filter((a) => a.isActive || approvedForArea(items, a.id).length > 0), [areas, items]);
  const selected = areaId ? printable.filter((a) => a.id === areaId) : printable;
  const teams = [
    { id: match.teamAId, name: match.teamAName },
    { id: match.teamBId, name: match.teamBName },
  ];
  const venue = match.venue;

  return (
    <Modal
      open
      size="lg"
      title={t('itemReview.print.title')}
      onClose={onClose}
      dismissOnOverlay
      footer={
        <>
          <Button onClick={onClose}>{t('common.close')}</Button>
          <Button variant="primary" icon="printer" onClick={() => window.print()} disabled={!venue || selected.length === 0}>
            {t('itemReview.print.print')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="ir-print-controls row">
          <Select
            label={t('itemReview.print.area')}
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
            options={[{ value: '', label: t('itemReview.print.allAreas') }, ...printable.map((a) => ({ value: a.id, label: bilingualName(a) }))]}
          />
          <Checkbox label={t('itemReview.print.photos')} checked={photos} onChange={(e) => setPhotos(e.target.checked)} />
        </div>
        {!venue ? (
          <Alert tone="warning">{t('itemReview.print.noVenue')}</Alert>
        ) : (
          <div className="ir-sheets">
            {selected.map((area) => {
              const allowed = approvedForArea(items, area.id);
              return (
                <section key={area.id} className="ir-sheet">
                  <header className="ir-sheet__head">
                    <h2 className="ir-sheet__title">{t('itemReview.print.sheetTitle', { area: bilingualName(area) })}</h2>
                    {area.note && <div className="ir-sheet__area-note">{area.note}</div>}
                    <dl className="ir-sheet__info">
                      <div>
                        <dt>{t('itemReview.print.match')}</dt>
                        <dd className="mono">{match.code}</dd>
                      </div>
                      <div>
                        <dt>{t('itemReview.print.teams')}</dt>
                        <dd>
                          {match.teamAName} – {match.teamBName}
                        </dd>
                      </div>
                      <div>
                        <dt>{t('itemReview.print.time')}</dt>
                        <dd>{match.scheduledStartTime ? fmt.dateTime(match.scheduledStartTime) : t('itemReview.matches.noTime')}</dd>
                      </div>
                      <div>
                        <dt>{t('itemReview.print.venue')}</dt>
                        <dd>
                          {bilingualName(venue)}
                          {venue.address ? ` · ${venue.address}` : ''}
                        </dd>
                      </div>
                    </dl>
                  </header>
                  {allowed.length === 0 ? (
                    <p className="ir-sheet__empty">{t('itemReview.print.empty')}</p>
                  ) : (
                    teams.map((team) => {
                      const list = allowed.filter((i) => i.teamId === team.id);
                      if (list.length === 0) return null;
                      return (
                        <div key={team.id} className="ir-sheet__team">
                          <h3>{team.name}</h3>
                          <table className="ir-sheet__table">
                            <thead>
                              <tr>
                                <th className="ir-sheet__check">{t('itemReview.print.columns.check')}</th>
                                <th className="ir-sheet__no">{t('itemReview.print.columns.no')}</th>
                                {photos && <th className="ir-sheet__photo">{t('itemReview.print.columns.photo')}</th>}
                                <th>{t('itemReview.print.columns.name')}</th>
                                <th className="ir-sheet__qty">{t('itemReview.print.columns.quantity')}</th>
                                <th>{t('itemReview.print.columns.note')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {list.map((item, i) => (
                                <tr key={item.id}>
                                  <td className="ir-sheet__check">
                                    <span className="ir-sheet__box" />
                                  </td>
                                  <td className="ir-sheet__no">{i + 1}</td>
                                  {photos && <td className="ir-sheet__photo">{item.images[0] && <PrintPhoto path={item.images[0]} />}</td>}
                                  <td>{item.name}</td>
                                  <td className="ir-sheet__qty">{item.quantity}</td>
                                  <td>{item.note}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    })
                  )}
                  <footer className="ir-sheet__foot">
                    <span>{t('itemReview.print.printedAt', { time: fmt.dateTime(printedAt) })}</span>
                    <span className="ir-sheet__sign">{t('itemReview.print.checkedBy')}</span>
                  </footer>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** First photo of an item, small enough for a printed row. */
function PrintPhoto({ path }: { path: string }) {
  const { url, error } = useProtectedFileUrl(ITEM_IMAGE_PATH, { path });
  if (url) return <img className="ir-sheet__img" src={url} alt="" />;
  return <Icon name={error ? 'alert' : 'image'} size={16} aria-hidden="true" />;
}
