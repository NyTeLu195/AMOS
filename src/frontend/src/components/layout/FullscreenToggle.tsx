import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';

/** Top bar button: shows the whole web app in full screen (browser Fullscreen API); hidden where the browser does not allow it. */
export function FullscreenToggle() {
  const { t } = useTranslation();
  const [active, setActive] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);

  useEffect(() => {
    const sync = () => setActive(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  if (typeof document === 'undefined' || !document.fullscreenEnabled) return null;

  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  const label = active ? t('topbar.exitFullscreen') : t('topbar.fullscreen');

  return <Button variant="ghost" size="sm" iconOnly icon={active ? 'minimize' : 'maximize'} label={label} title={label} onClick={toggle} />;
}
