import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Popover } from '@/components/ui/Popover';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLabels } from '@/i18n/helpers';

export function UserMenu() {
  const { t } = useTranslation();
  const { me, logout } = useAuth();
  const labels = useLabels();
  if (!me) return null;
  const initials = (me.displayName || me.userName).trim().slice(0, 1).toUpperCase();

  return (
    <Popover
      width={260}
      trigger={({ toggle, open }) => (
        <Button variant="ghost" size="sm" onClick={toggle} aria-expanded={open} aria-haspopup="menu" title={t('topbar.userMenu')}>
          <span className="avatar" aria-hidden="true">
            {initials}
          </span>
          <span className="user-menu__name">{me.displayName}</span>
          <Icon name="chevronDown" size={12} />
        </Button>
      )}
    >
      {(close) => (
        <div>
          <div className="menu__header">
            <div>
              <strong>{me.displayName}</strong>
            </div>
            <div className="subtle mono">{me.userName}</div>
            <div className="subtle">{me.roles.map(labels.role).join(', ')}</div>
          </div>
          <div className="menu" role="menu">
            <Link to="/profile" className="menu__item" role="menuitem" onClick={close}>
              <Icon name="user" />
              {t('nav.profile')}
            </Link>
            <div className="menu__separator" />
            <button
              type="button"
              className="menu__item"
              role="menuitem"
              onClick={() => {
                close();
                void logout();
              }}
            >
              <Icon name="logout" />
              {t('topbar.signOut')}
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
