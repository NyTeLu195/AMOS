import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { NAV_ITEMS, NAV_SECTIONS } from '@/app/navigation';
import { Icon } from '@/components/ui/Icon';
import { useAuth } from '@/features/auth/AuthProvider';

/** Sidebar navigation filtered by the signed-in user's permissions. */
export function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const visible = NAV_ITEMS.filter((item) => can(item.requirement));
  // Exact matching for items that are a prefix of another item (/admin vs /admin/users, /heroes vs /heroes/sync).
  const exact = new Set(visible.filter((a) => visible.some((b) => b !== a && b.path.startsWith(`${a.path}/`))).map((a) => a.path));

  return (
    <nav className={`sidebar${collapsed ? ' sidebar--collapsed' : ''}`} aria-label={t('common.appName')}>
      <div className="sidebar__brand">
        <span className="sidebar__logo" aria-hidden="true">
          A
        </span>
        {!collapsed && (
          <div className="sidebar__brand-text">
            <div className="sidebar__brand-name">{t('common.appName')}</div>
            <div className="sidebar__brand-tagline">{t('common.appTagline')}</div>
          </div>
        )}
      </div>
      <div className="sidebar__scroll">
        {NAV_SECTIONS.map((section) => {
          const items = visible.filter((i) => i.section === section);
          if (items.length === 0) return null;
          return (
            <div className="sidebar__section" key={section}>
              {!collapsed && <div className="sidebar__section-title">{t(`nav.sections.${section}`)}</div>}
              {items.map((item) => (
                <NavLink
                  key={item.key}
                  to={item.path}
                  end={exact.has(item.path)}
                  className={({ isActive }) => `sidebar__link${isActive ? ' sidebar__link--active' : ''}`}
                  title={collapsed ? t(`nav.${item.key}`) : undefined}
                  onClick={onNavigate}
                >
                  <Icon name={item.icon} size={17} />
                  {!collapsed && <span className="sidebar__label">{t(`nav.${item.key}`)}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
