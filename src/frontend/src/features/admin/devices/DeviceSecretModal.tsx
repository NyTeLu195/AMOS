import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Modal } from '@/components/ui';
import type { DeviceRegistrationResult } from '@/lib/api/types';
import { copyText } from '@/lib/clipboard';

/** Shows the device secret exactly once after registration (ADR-006). */
export function DeviceSecretModal({ result, onClose }: { result: DeviceRegistrationResult | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!result) return;
    // Falls back for plain-HTTP LAN addresses; if refused the secret stays selectable.
    if (await copyText(result.deviceSecret)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Modal
      open={result !== null}
      title={t('admin.devices.secret.title')}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose} data-autofocus>
          {t('admin.devices.secret.understood')}
        </Button>
      }
    >
      {result && (
        <div className="stack">
          <Alert tone="warning">{t('admin.devices.secret.warning')}</Alert>
          <dl className="kv">
            <dt>{t('fields.code')}</dt>
            <dd className="mono">{result.device.code}</dd>
            <dt>{t('fields.name')}</dt>
            <dd>{result.device.name}</dd>
            <dt>{t('admin.devices.secret.deviceId')}</dt>
            <dd className="mono">{result.device.id}</dd>
          </dl>
          <div className="field">
            <span className="field__label">{t('admin.devices.secret.secret')}</span>
            <div className="secret-box">
              <code>{result.deviceSecret}</code>
              <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={() => void copy()}>
                {copied ? t('common.copied') : t('common.copy')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
