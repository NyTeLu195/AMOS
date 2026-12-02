import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, CheckboxGroup, ErrorAlert, Input, Modal, Select } from '@/components/ui';
import { useLabels } from '@/i18n/helpers';
import { DEVICE_TYPES, ROLES, type DeviceDto, type DeviceType } from '@/lib/api/types';

export interface DeviceFormValues {
  code: string;
  name: string;
  deviceType: DeviceType;
  allowedRoles: string[];
  assignedRoom: string;
  approveImmediately: boolean;
}

interface Props {
  open: boolean;
  /** null = register this browser */
  device: DeviceDto | null;
  /** This browser already holds a credential (registering replaces it). */
  replacesCredential: boolean;
  /** Current user may approve immediately (Devices.Manage). */
  canApprove: boolean;
  onClose: () => void;
  onSubmit: (values: DeviceFormValues) => Promise<unknown>;
}

export function DeviceFormModal({ open, device, replacesCredential, canApprove, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const labels = useLabels();
  const registering = device === null;
  const [values, setValues] = useState<DeviceFormValues>(() => initial(device));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(device));
      setSubmitted(false);
      setError(null);
    }
  }, [open, device]);

  const set = <K extends keyof DeviceFormValues>(key: K, value: DeviceFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const errors = {
    code: registering && !values.code.trim() ? t('validation.required') : undefined,
    name: !values.name.trim() ? t('validation.required') : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(values);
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
      title={registering ? t('admin.devices.register.title') : t('admin.devices.editTitle', { code: device?.code })}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="device-form" loading={pending}>
            {registering ? t('admin.devices.thisBrowser.register') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="device-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        {registering && replacesCredential && <Alert tone="warning">{t('admin.devices.thisBrowser.replaceWarning')}</Alert>}
        <div className="form-row">
          <Input
            label={t('fields.code')}
            value={values.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            disabled={!registering}
            maxLength={64}
            hint={registering ? t('admin.devices.register.codeHint') : undefined}
            error={submitted ? errors.code : undefined}
            className="mono"
          />
          <Input
            label={t('fields.name')}
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            maxLength={128}
            error={submitted ? errors.name : undefined}
          />
        </div>
        <div className="form-row">
          <Select
            label={t('fields.deviceType')}
            value={values.deviceType}
            onChange={(e) => set('deviceType', e.target.value as DeviceType)}
            options={DEVICE_TYPES.map((d) => ({ value: d, label: labels.deviceType(d) }))}
          />
          <Input
            label={t('fields.assignedRoom')}
            optional
            value={values.assignedRoom}
            onChange={(e) => set('assignedRoom', e.target.value)}
            maxLength={128}
          />
        </div>
        <CheckboxGroup
          label={t('fields.allowedRoles')}
          hint={t('admin.devices.register.allowedRolesHint')}
          options={ROLES.map((r) => ({ value: r, label: labels.role(r) }))}
          value={values.allowedRoles}
          onChange={(roles) => set('allowedRoles', roles)}
        />
        {registering && canApprove && (
          <div className="stack-sm">
            <Checkbox
              label={t('admin.devices.register.approveImmediately')}
              checked={values.approveImmediately}
              onChange={(e) => set('approveImmediately', e.target.checked)}
            />
            <span className="field__hint">{t('admin.devices.register.approveHint')}</span>
          </div>
        )}
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

function initial(device: DeviceDto | null): DeviceFormValues {
  return device
    ? {
        code: device.code,
        name: device.name,
        deviceType: device.deviceType,
        allowedRoles: [...device.allowedRoles],
        assignedRoom: device.assignedRoom ?? '',
        approveImmediately: false,
      }
    : { code: '', name: '', deviceType: 'StrategyRoom', allowedRoles: [], assignedRoom: '', approveImmediately: true };
}
