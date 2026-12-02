import { useTranslation } from 'react-i18next';

export function Spinner({ size = 'md', label }: { size?: 'md' | 'lg'; label?: string }) {
  return <span className={`spinner${size === 'lg' ? ' spinner--lg' : ''}`} role="status" aria-label={label} />;
}

/** Loading UI state for a page section. */
export function LoadingState({ message }: { message?: string }) {
  const { t } = useTranslation();
  const text = message ?? t('ui.states.loading');
  return (
    <div className="state" aria-live="polite">
      <Spinner size="lg" label={text} />
      <div>{text}</div>
    </div>
  );
}
