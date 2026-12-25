import { Box } from '@chakra-ui/react';
import { AccountMenu, AppCommitProvider, AppShell, BuildInfo, LanguageMenu, SignOutMenuItem, useFrontendOutdated, type NavItem, type NavLink } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBuilding, LuClipboardList, LuPackage, LuPackageCheck, LuShieldCheck, LuShoppingCart } from 'react-icons/lu';
import { Link, useLocation } from 'react-router';
import { useSession } from '../auth/AuthGate';
import { useBackendBuilds } from '../api/builds';
import { useRuntimeConfig, withBase } from '../config';
import { useAllBackendAccess, type NavService } from '../auth/useAccess';
import { usePurchasingRoles, type PurchasingRoles } from '../auth/usePurchasingRoles';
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
  service: NavService;
  /** Further pages that belong to this entry. */
  also?: string[];
  /** Offers the entry only to users with a role of that backend; without it, to everyone the backend does not deny. */
  allow?: (roles: NavRoles) => boolean;
}

/** The purchasing roles the navigation depends on; none until /me is known. */
export type NavRoles = Partial<Pick<PurchasingRoles, 'isPurchaser' | 'isSystemAdmin' | 'canSeeReceiving'>>;

/**
 * The navigation: flat entries by object or task (a purchaser who is also an admin sees six). A nav group (a menu) is
 * only for admin-style sets of pages, never one per backend. Later entries (stock) are added here.
 */
const NAV: NavEntry[] = [
  { href: paths.parts, labelKey: 'nav.parts', icon: <LuPackage />, service: 'partbook' },
  { href: paths.companies, labelKey: 'nav.companies', icon: <LuBuilding />, service: 'partbook' },
  { href: paths.batches, labelKey: 'nav.batches', icon: <LuClipboardList />, service: 'procurementHub' },
  { href: paths.purchasing, labelKey: 'nav.purchasing', icon: <LuShoppingCart />, service: 'procurementHub', also: [paths.vendorOrders], allow: (r) => !!r.isPurchaser },
  { href: paths.receiving, labelKey: 'nav.receiving', icon: <LuPackageCheck />, service: 'procurementHub', also: [paths.deliveries], allow: (r) => !!r.canSeeReceiving },
  { href: paths.admin, labelKey: 'nav.admin', icon: <LuShieldCheck />, service: 'procurementHub', allow: (r) => !!(r.isSystemAdmin || r.isPurchaser) },
];

/**
 * The navigation links. An entry is left out only when the backend of its primary data answered 403 for the user
 * (`denied`); while that is not known, or after another failure, the entry stays so its page can show its own state.
 */
export function navLinks(t: (key: string) => string, pathname: string, denied: (service: NavService) => boolean, roles: NavRoles = {}): NavItem[] {
  return NAV.filter((e) => !denied(e.service) && (e.allow?.(roles) ?? true)).map(
    (e): NavLink => ({ href: e.href, label: t(e.labelKey), icon: e.icon, active: [e.href, ...(e.also ?? [])].some((href) => isActive(href, pathname)) }),
  );
}

/** The team app frame (AppShell) with this app's navigation and account menu; the footer shows this build only. */
export function AppFrame({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useSession();
  const { orgName } = useRuntimeConfig();
  const access = useAllBackendAccess();
  const roles = usePurchasingRoles();
  const { change } = useChangeLanguage();
  const { pathname } = useLocation();
  const commit = __APP_COMMIT__ === 'unknown' ? null : __APP_COMMIT__;
  // A newer deployment of this front end only; never compared with a backend and never blocks writes.
  const frontendOutdated = useFrontendOutdated({ buildCommit: __APP_COMMIT__, url: withBase('/version.json') });
  const builds = useBackendBuilds();
  const components = [
    // One entry per backend, display only. Later backends add a line here.
    ...(builds.partbook ? [{ name: t('build.partbook'), version: builds.partbook.version, commit: builds.partbook.commit }] : []),
    ...(builds.procurementHub ? [{ name: t('build.procurementHub'), version: builds.procurementHub.version, commit: builds.procurementHub.commit }] : []),
    ...(builds.scantally ? [{ name: t('build.scantally'), version: builds.scantally.version, commit: builds.scantally.commit }] : []),
  ];
  const nav = navLinks(t, pathname, (service) => access[service].status === 'denied', roles);
  const name = (user.profile.name as string | undefined) ?? user.profile.email ?? t('user.unknown');

  // The language lives in the account menu, folded under one item.
  const languages = SUPPORTED_LANGUAGES.map((lang) => ({ value: lang, label: t(`language.${lang}`) }));

  return (
    <AppCommitProvider buildCommit={__APP_COMMIT__} frontendOutdated={frontendOutdated}>
      {/* AppShell renders AppOutdatedBanner itself. */}
      <AppShell
        appName={t('app.name')}
        // More than five entries leave no room beside them for the organization; phones, where they fold away, keep it.
        orgName={orgName && <Box as="span" hideFrom={nav.length > 5 ? 'md' : undefined}>{orgName}</Box>}
        nav={nav}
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
