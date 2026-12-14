import { AccountMenu, AppCommitProvider, AppShell, BuildInfo, LanguageMenu, SignOutMenuItem, useFrontendOutdated, type NavItem, type NavLink } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBuilding, LuPackage } from 'react-icons/lu';
import { Link, useLocation } from 'react-router';
import { useSession } from '../auth/AuthGate';
import { useBackendBuilds } from '../api/builds';
import { useRuntimeConfig, withBase } from '../config';
import { useAllBackendAccess } from '../auth/useAccess';
import type { ServiceName } from '../configSchema';
import { SUPPORTED_LANGUAGES, type Language } from '../i18n';
import { useChangeLanguage } from '../i18n/useLanguage';
import { paths } from '../paths';

const renderLink = (href: string, children: ReactNode) => <Link to={href}>{children}</Link>;

/** Whether `href` is the page at `pathname` or one of its subpages. */
export function isActive(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

/** One navigation entry: where it goes and the backend its page's primary data comes from. */
interface NavEntry {
  href: string;
  labelKey: string;
  icon: ReactNode;
  service: ServiceName;
}

/**
 * The navigation: flat entries by object or task, about five at most. A nav group (a menu) is only for admin-style
 * sets of pages, never one per backend. Later entries (purchase orders, stock) are added here.
 */
const NAV: NavEntry[] = [
  { href: paths.parts, labelKey: 'nav.parts', icon: <LuPackage />, service: 'partbook' },
  { href: paths.companies, labelKey: 'nav.companies', icon: <LuBuilding />, service: 'partbook' },
];

/**
 * The navigation links. An entry is left out only when the backend of its primary data answered 403 for the user
 * (`denied`); while that is not known, or after another failure, the entry stays so its page can show its own state.
 */
export function navLinks(t: (key: string) => string, pathname: string, denied: (service: ServiceName) => boolean): NavItem[] {
  return NAV.filter((e) => !denied(e.service)).map((e): NavLink => ({ href: e.href, label: t(e.labelKey), icon: e.icon, active: isActive(e.href, pathname) }));
}

/** The team app frame (AppShell) with this app's navigation and account menu; the footer shows this build only. */
export function AppFrame({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useSession();
  const { orgName } = useRuntimeConfig();
  const access = useAllBackendAccess();
  const { change } = useChangeLanguage();
  const { pathname } = useLocation();
  const commit = __APP_COMMIT__ === 'unknown' ? null : __APP_COMMIT__;
  // A newer deployment of this front end only; never compared with a backend and never blocks writes.
  const frontendOutdated = useFrontendOutdated({ buildCommit: __APP_COMMIT__, url: withBase('/version.json') });
  const builds = useBackendBuilds();
  const components = [
    // One entry per backend, display only. Later backends add a line here.
    ...(builds.partbook ? [{ name: t('build.partbook'), version: builds.partbook.version, commit: builds.partbook.commit }] : []),
  ];
  const name = (user.profile.name as string | undefined) ?? user.profile.email ?? t('user.unknown');

  // The language lives in the account menu, folded under one item.
  const languages = SUPPORTED_LANGUAGES.map((lang) => ({ value: lang, label: t(`language.${lang}`) }));

  return (
    <AppCommitProvider buildCommit={__APP_COMMIT__} frontendOutdated={frontendOutdated}>
      {/* AppShell renders AppOutdatedBanner itself. */}
      <AppShell
        appName={t('app.name')}
        orgName={orgName}
        nav={navLinks(t, pathname, (service) => access[service].status === 'denied')}
        renderLink={renderLink}
        account={
          <AccountMenu name={name} image={user.profile.picture} detail={user.profile.email}>
            <LanguageMenu languages={languages} value={i18n.resolvedLanguage ?? 'en'} onChange={(lang) => change(lang as Language)} />
            <SignOutMenuItem onSelect={() => void logout()} />
          </AccountMenu>
        }
        buildInfo={<BuildInfo name={t('app.name')} commit={commit} builtAt={__APP_BUILT_AT__} components={components} />}
      >
        {children}
      </AppShell>
    </AppCommitProvider>
  );
}
