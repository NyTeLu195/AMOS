import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ConfirmDialog, Input, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { identityAdminApi, identityKeys, useDesktopPin, useInvalidatingMutation } from '../api';

const PIN_PATTERN = /^\d{4,8}$/;

/**
 * Shared referee PIN of the strategy-room desktop app (ADR-047): unlocks the app settings, exit and emergency release
 * on every machine. Only its hash is stored; machines keep a local copy of the hash to work offline.
 */
export function DesktopPinCard() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(Permissions.DevicesManage);
  const query = useDesktopPin();
  const [pin, setPin] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState<'set' | 'remove' | null>(null);
  const mutation = useInvalidatingMutation(
    ({ value, reason }: { value: string | null; reason: string }) => identityAdminApi.setDesktopPin(value, reason),
    [identityKeys.desktopPin],
  );
  const valid = PIN_PATTERN.test(pin);
  const configured = query.data?.configured ?? false;

  return (
    <Card
      title={t('admin.devices.desktopPin.title')}
      subtitle={t('admin.devices.desktopPin.subtitle')}
      actions={
        query.data ? (
          configured ? (
            <Badge tone="success" dot>
              {t('admin.devices.desktopPin.configured')}
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              {t('admin.devices.desktopPin.notConfigured')}
            </Badge>
          )
        ) : null
      }
    >
      <div className="stack-sm">
        {configured && query.data?.updatedAt && (
          <div className="subtle">{t('admin.devices.desktopPin.updatedAt', { at: fmt.dateTime(query.data.updatedAt) })}</div>
        )}
        {!configured && query.data && <div className="subtle">{t('admin.devices.desktopPin.openWarning')}</div>}
        {canEdit ? (
          <form
            className="stack-sm" style={{ maxWidth: 360 }}
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (valid) setPending('set');
            }}
          >
            <Input
              id="desktop-pin"
              label={configured ? t('admin.devices.desktopPin.newPin') : t('admin.devices.desktopPin.pin')}
              hint={t('admin.devices.desktopPin.hint')}
              error={touched && !valid ? t('admin.devices.desktopPin.invalid') : undefined}
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
            <div className="row">
              <Button type="submit" icon="key">
                {t('admin.devices.desktopPin.save')}
              </Button>
              {configured && (
                <Button type="button" variant="danger-ghost" onClick={() => setPending('remove')}>
                  {t('admin.devices.desktopPin.remove')}
                </Button>
              )}
            </div>
          </form>
        ) : (
          <div className="subtle">{t('admin.devices.desktopPin.readOnly')}</div>
        )}
      </div>
      <ConfirmDialog
        open={pending !== null}
        tone={pending === 'remove' ? 'danger' : 'primary'}
        title={pending === 'remove' ? t('admin.devices.desktopPin.removeTitle') : t('admin.devices.desktopPin.saveTitle')}
        message={pending === 'remove' ? t('admin.devices.desktopPin.removeMessage') : t('admin.devices.desktopPin.saveMessage')}
        confirmLabel={pending === 'remove' ? t('admin.devices.desktopPin.remove') : t('admin.devices.desktopPin.save')}
        onClose={() => setPending(null)}
        onConfirm={async (reason) => {
          await mutation.mutateAsync({ value: pending === 'remove' ? null : pin, reason });
          toast.success(t(pending === 'remove' ? 'admin.devices.desktopPin.removed' : 'admin.devices.desktopPin.saved'));
          setPin('');
          setTouched(false);
        }}
      />
    </Card>
  );
}
