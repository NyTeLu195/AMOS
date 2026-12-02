import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Popover } from '@/components/ui/Popover';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { LANGUAGES } from '@/lib/api/types';

/**
 * Language switcher. Signed in: also persists the account preference (PUT /api/auth/me/language)
 * so notifications and other devices follow it (§43). Signed out: remembered for this browser only.
 */
export function LanguageSwitcher({ compact }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const { setLanguage } = useAuth();
  const toast = useToast();
  const errorText = useErrorText();

  const choose = async (lang: string, close: () => void) => {
    close();
    try {
      await setLanguage(lang);
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  return (
    <Popover
      width={200}
      trigger={({ toggle, open }) => (
        <Button variant="ghost" size="sm" onClick={toggle} aria-expanded={open} aria-haspopup="menu" title={t('topbar.language')}>
          <Icon name="globe" />
          {!compact && <span>{t(`languages.${i18n.language}`, { defaultValue: i18n.language })}</span>}
          <Icon name="chevronDown" size={12} />
        </Button>
      )}
    >
      {(close) => (
        <div className="menu" role="menu">
          {LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              role="menuitemradio"
              aria-checked={i18n.language === lang}
              lang={lang}
              className={`menu__item${i18n.language === lang ? ' menu__item--active' : ''}`}
              onClick={() => void choose(lang, close)}
            >
              <span className="grow">{t(`languages.${lang}`)}</span>
              {i18n.language === lang && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}
