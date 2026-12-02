import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '@/i18n/helpers';
import { toApiError } from '@/lib/api/errors';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

export function EmptyState({
  title,
  description,
  icon = 'inbox',
  action,
}: {
  title?: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="state">
      <div className="state__icon">
        <Icon name={icon} size={22} />
      </div>
      <div className="state__title">{title ?? t('ui.states.empty')}</div>
      {description && <div className="state__description">{description}</div>}
      {action}
    </div>
  );
}

/** Error UI state with translated message and retry. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const apiError = toApiError(error);
  return (
    <div className="state" role="alert">
      <div className="state__icon" style={{ color: 'var(--color-danger)', background: 'var(--color-danger-soft)' }}>
        <Icon name="alert" size={22} />
      </div>
      <div className="state__title">{t('ui.states.error')}</div>
      <div className="state__description">{errorText(error)}</div>
      {apiError.correlationId && <div className="subtle mono">{t('errors.reference', { id: apiError.correlationId })}</div>}
      {onRetry && (
        <Button icon="refresh" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export type AlertTone = 'info' | 'warning' | 'danger' | 'success';

const ALERT_ICONS: Record<AlertTone, IconName> = {
  info: 'info',
  warning: 'alert',
  danger: 'alert',
  success: 'check',
};

export function Alert({ tone = 'info', children, detail }: { tone?: AlertTone; children: ReactNode; detail?: ReactNode }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={ALERT_ICONS[tone]} className="alert__icon" />
      <div className="alert__content">
        <div>{children}</div>
        {detail && <div className="alert__detail">{detail}</div>}
      </div>
    </div>
  );
}

/** Inline error for forms / dialogs (Validation Error, Conflict…). */
export function ErrorAlert({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  if (!error) return null;
  const e = toApiError(error);
  const fieldErrors = e.fieldErrors ? Object.entries(e.fieldErrors) : [];
  return (
    <Alert
      tone="danger"
      detail={
        fieldErrors.length > 0 || e.correlationId ? (
          <>
            {fieldErrors.map(([field, messages]) => (
              <div key={field}>
                <span className="mono">{field}</span>: {messages.join(', ')}
              </div>
            ))}
            {e.correlationId && <div className="mono">{t('errors.reference', { id: e.correlationId })}</div>}
          </>
        ) : undefined
      }
    >
      {errorText(error)}
    </Alert>
  );
}
