import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Modal } from '@/components/ui';
import type { NodeCredentialsDto } from '../types';
import { copyText } from '@/lib/clipboard';

function CopyBox({ value, label, multiline }: { value: string; label: string; multiline?: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Falls back for plain-HTTP LAN addresses; if refused the value stays selectable.
    if (await copyText(value)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      <div className="secret-box">
        <code className={multiline ? 'sync-multiline' : undefined}>{value}</code>
        <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={() => void copy()}>
          {copied ? t('common.copied') : t('common.copy')}
        </Button>
      </div>
    </div>
  );
}

/** Shows a Local Server's Node ID + key exactly once (after registration or key rotation). */
export function NodeCredentialsModal({ credentials, onClose }: { credentials: NodeCredentialsDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const settings = credentials ? `"Sync": {\n  "Role": "Local",\n  "NodeId": "${credentials.nodeId}",\n  "NodeKey": "${credentials.key}"\n}` : '';
  const env = credentials ? `Sync__Role=Local\nSync__NodeId=${credentials.nodeId}\nSync__NodeKey=${credentials.key}` : '';
  return (
    <Modal
      open={credentials !== null}
      title={credentials ? `${t('sync.credentials.title')} · ${credentials.name}` : t('sync.credentials.title')}
      size="lg"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose} data-autofocus>
          {t('sync.credentials.understood')}
        </Button>
      }
    >
      {credentials && (
        <div className="stack">
          <Alert tone="warning">{t('sync.credentials.warning')}</Alert>
          <CopyBox label={`${t('sync.credentials.nodeId')} (Sync:NodeId)`} value={credentials.nodeId} />
          <CopyBox label={`${t('sync.credentials.key')} (Sync:NodeKey)`} value={credentials.key} />
          <div className="stack-sm">
            <h3 className="card__title">{t('sync.credentials.configTitle')}</h3>
            <p className="muted">{t('sync.credentials.configHint')}</p>
            <CopyBox label={t('sync.credentials.settingsLabel')} value={settings} multiline />
            <CopyBox label={t('sync.credentials.envLabel')} value={env} multiline />
          </div>
        </div>
      )}
    </Modal>
  );
}
