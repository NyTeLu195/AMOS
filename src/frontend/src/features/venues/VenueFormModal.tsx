import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, ErrorAlert, Input, Modal, TextArea } from '@/components/ui';
import type { Venue, VenueRequest } from '@/features/prematch/types';

interface AreaDraft {
  key: number;
  name: string;
  nameEn: string;
}

interface FormValues {
  code: string;
  name: string;
  nameEn: string;
  address: string;
  note: string;
  isActive: boolean;
  /** Create only: initial areas. */
  areas: AreaDraft[];
}

interface Props {
  open: boolean;
  /** null = create. */
  venue: Venue | null;
  onClose: () => void;
  onSubmit: (body: VenueRequest) => Promise<unknown>;
}

const DEFAULT_AREAS = ['waitingRoom', 'strategyRoom', 'makeupRoom', 'matchTable'] as const;

/** Create / edit a venue. On create the form is prefilled with the template areas, editable before saving. */
export function VenueFormModal({ open, venue, onClose, onSubmit }: Props) {
  const { t, i18n } = useTranslation();
  const creating = venue === null;
  const nextKey = useRef(0);
  const initial = (): FormValues =>
    venue
      ? { code: venue.code, name: venue.name, nameEn: venue.nameEn ?? '', address: venue.address ?? '', note: venue.note ?? '', isActive: venue.isActive, areas: [] }
      : {
          code: '',
          name: '',
          nameEn: '',
          address: '',
          note: '',
          isActive: true,
          areas: DEFAULT_AREAS.map((k) => ({
            key: nextKey.current++,
            name: t(`venues.defaultAreas.${k}`),
            nameEn: i18n.getFixedT('en')(`venues.defaultAreas.${k}`),
          })),
        };
  const [values, setValues] = useState<FormValues>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial());
      setSubmitted(false);
      setError(null);
    }
    // Reset only when the dialog opens or targets another venue.
  }, [open, venue]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const setArea = (key: number, patch: Partial<AreaDraft>) => set('areas', values.areas.map((a) => (a.key === key ? { ...a, ...patch } : a)));

  const areaNames = values.areas.map((a) => a.name.trim().toLocaleLowerCase());
  const areaError = (a: AreaDraft, index: number) => {
    const n = a.name.trim().toLocaleLowerCase();
    if (!n) return t('validation.required');
    if (areaNames.indexOf(n) !== index) return t('venues.form.areaNameDuplicate');
    return undefined;
  };
  const errors = {
    code: !values.code.trim() ? t('validation.required') : undefined,
    name: !values.name.trim() ? t('validation.required') : undefined,
    areas: creating && values.areas.some((a, i) => areaError(a, i)) ? 'invalid' : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        code: values.code.trim(),
        name: values.name.trim(),
        nameEn: values.nameEn.trim() || null,
        address: values.address.trim() || null,
        note: values.note.trim() || null,
        isActive: values.isActive,
        areas: creating ? values.areas.map((a, i) => ({ name: a.name.trim(), nameEn: a.nameEn.trim() || null, note: null, order: i + 1, isActive: true })) : null,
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
      title={creating ? t('venues.form.createTitle') : t('venues.form.editTitle', { code: venue?.code })}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="venue-form" loading={pending}>
            {creating ? t('common.create') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="venue-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <ErrorAlert error={error} />
        <div className="form-row">
          <Input
            label={t('venues.fields.code')}
            value={values.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            maxLength={32}
            hint={t('venues.form.codeHint')}
            error={submitted ? errors.code : undefined}
            className="mono"
          />
          <Input
            label={t('venues.fields.name')}
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            maxLength={200}
            error={submitted ? errors.name : undefined}
          />
        </div>
        <Input
          label={t('venues.fields.nameEn')}
          optional
          value={values.nameEn}
          onChange={(e) => set('nameEn', e.target.value)}
          maxLength={200}
          hint={t('venues.form.nameEnHint')}
        />
        <Input
          label={t('venues.fields.address')}
          optional
          value={values.address}
          onChange={(e) => set('address', e.target.value)}
          maxLength={300}
        />
        <TextArea label={t('venues.fields.note')} optional rows={2} value={values.note} onChange={(e) => set('note', e.target.value)} maxLength={1000} />
        <Checkbox label={t('venues.fields.active')} checked={values.isActive} onChange={(e) => set('isActive', e.target.checked)} />

        {creating ? (
          <div className="stack-sm">
            <div className="row-between">
              <strong>{t('venues.form.areasTitle')}</strong>
              <Button
                size="sm"
                variant="ghost"
                icon="plus"
                onClick={() => set('areas', [...values.areas, { key: nextKey.current++, name: '', nameEn: '' }])}
              >
                {t('venues.form.addArea')}
              </Button>
            </div>
            <div className="subtle">{t('venues.form.areasHint')}</div>
            {values.areas.length === 0 && <Alert tone="info">{t('venues.form.noAreas')}</Alert>}
            {values.areas.map((a, i) => (
              <div key={a.key} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div className="grow">
                  <Input
                    aria-label={t('venues.fields.areaName')}
                    value={a.name}
                    maxLength={100}
                    onChange={(e) => setArea(a.key, { name: e.target.value })}
                    error={submitted ? areaError(a, i) : undefined}
                  />
                </div>
                <div className="grow">
                  <Input
                    aria-label={t('venues.fields.areaNameEn')}
                    placeholder={t('venues.fields.areaNameEn')}
                    value={a.nameEn}
                    maxLength={100}
                    onChange={(e) => setArea(a.key, { nameEn: e.target.value })}
                  />
                </div>
                <Button
                  variant="danger-ghost"
                  iconOnly
                  icon="trash"
                  label={t('venues.form.removeArea')}
                  onClick={() => set('areas', values.areas.filter((x) => x.key !== a.key))}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="subtle">{t('venues.form.editAreasHint')}</div>
        )}
      </form>
    </Modal>
  );
}
