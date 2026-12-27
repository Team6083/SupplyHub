import { Badge, HStack, IconButton, Link as ChakraLink, Stack, Text } from '@chakra-ui/react';
import { toaster, ToggleTip } from '@team6083/ui';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCopy, LuExternalLink, LuStickyNote } from 'react-icons/lu';
import type { Part, PartStatus } from '../../api/partbook/generated/model';
import { ClampedText } from '../../components/ClampedText';
import { RouteAnchor } from '../../components/RouteLinks';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import { paths } from '../../paths';
import { useCompanyLookup, usePartLookup } from './reference';

/** Active is the normal state and shows nothing; only inactive is marked. */
export function StatusBadge({ status }: { status: PartStatus }) {
  const { t } = useTranslation();
  return status === 'active' ? null : <Badge variant="outline">{t('status.inactive')}</Badge>;
}

/**
 * A button that opens a record's description, only when it has one: tables do not show the text itself. A tap or the
 * keyboard opens it, so it works on phones and needs no write access. `record` names the row in the button's label.
 */
export function DescriptionTip({ text, record }: { text: string; record: string }) {
  const { t } = useTranslation('parts');
  if (!text?.trim()) return null;
  const label = `${t('description')}: ${record}`;
  return (
    <ToggleTip
      lazyMount unmountOnExit
      content={text}
      contentProps={{
        'aria-label': label, textStyle: 'sm', fontWeight: 'normal', textAlign: 'start', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
        maxW: 'min(24rem, calc(100vw - 2rem))', maxH: 'min(15rem, var(--available-height))', overflowY: 'auto',
      }}
    >
      <IconButton variant="ghost" size="sm" my="-1.5" color="fg.muted" aria-label={label}><LuStickyNote /></IconButton>
    </ToggleTip>
  );
}

/** A SKU or part number with a button that copies exactly it, to paste into a shop's search; nothing without one. */
export function CopyableCode({ value }: { value: string | null }) {
  const { t } = useTranslation();
  if (!value) return null;
  // Without a secure origin there is no `navigator.clipboard`: that throws here too.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toaster.success({ title: t('copy.done') });
    } catch {
      toaster.error({ title: t('copy.failed') });
    }
  };
  return (
    <HStack as="span" display="inline-flex" gap="0" minW="0" maxW="full">
      <Text as="span" minW="0" overflowWrap={{ base: 'anywhere', md: 'normal' }}>{value}</Text>
      {/* The margins take the button's height down to the smallest text's line, and put its icon at the edge of a phone's card. */}
      <IconButton variant="ghost" size="sm" my="-2.5" me={{ base: '-2.5', md: '0' }} color="fg.muted" aria-label={t('copy.label', { value })} onClick={() => void copy()}><LuCopy /></IconButton>
    </HStack>
  );
}

/** A supplier part's SKU, if any, with its product barcode on a muted line below. */
export function SkuWithBarcode({ sku, gtin }: { sku: string | null; gtin: string }) {
  const { t } = useTranslation();
  return (
    <Stack as="span" display="inline-flex" gap="0" align={{ base: 'flex-end', md: 'flex-start' }}>
      <CopyableCode value={sku} />
      <Text as="span" textStyle="xs" color="fg.muted" whiteSpace="nowrap">{t('barcodeValue', { value: gtin })}</Text>
    </Stack>
  );
}

/**
 * For a page's TitleBar with badges after the title: they are centred on its capitals, not on its line, whose middle is
 * higher or lower depending on the font. The margin gives the line its height back; a browser without `text-box`
 * centres on the line.
 */
export const levelBadges = {
  '@supports (text-box: trim-both cap alphabetic)': { '& h1': { textBox: 'trim-both cap alphabetic', marginBlock: '0.28em' } },
};

/** The flags of a part as grey badges: roles of the part, not statuses. Purchaseable is the normal state: only its absence is marked. */
export function PartFlags({ part }: { part: Pick<Part, 'isTemplate' | 'variantOfId' | 'isVirtual' | 'isPurchaseable' | 'isAssembly'> }) {
  const { t } = useTranslation('parts');
  const flags: [boolean, string][] = [
    [part.isTemplate, 'template'],
    [part.variantOfId !== null, 'variant'],
    [part.isVirtual, 'virtual'],
    [!part.isPurchaseable, 'notPurchaseable'],
    [part.isAssembly, 'assembly'],
  ];
  const shown = flags.filter(([on]) => on);
  if (shown.length === 0) return null;
  return (
    <HStack gap="1" wrap="wrap">
      {shown.map(([, key]) => <Badge key={key}>{t(`flags.${key}`)}</Badge>)}
    </HStack>
  );
}

/** The name of a part as a link to its page; without a `name` the part is looked up by id, once for every row that names it. */
export function PartLink({ id, name }: { id: string; name?: string }) {
  const q = usePartLookup(name === undefined ? id : undefined);
  return <RouteAnchor to={paths.part(id)}>{name ?? q.data?.name ?? id}</RouteAnchor>;
}

/** The name of a company as a link to its page (looked up by id, shared). */
export function CompanyLink({ id }: { id: string }) {
  const q = useCompanyLookup(id);
  return <RouteAnchor to={paths.company(id)}>{q.data?.name ?? id}</RouteAnchor>;
}

/** A link to an outside page for a URL someone typed in: only http(s) is linked; anything else is shown as text. */
export function ExternalUrl({ url, label }: { url: string | null; label: string }) {
  const href = safeHttpUrl(url);
  if (!url) return <>—</>;
  if (!href) return <>{url}</>;
  return (
    <ChakraLink href={href} target="_blank" rel="noopener noreferrer" aria-label={`${url}: ${label}`} minW="0">
      <span style={{ overflowWrap: 'anywhere' }}>{url}</span><LuExternalLink />
    </ChakraLink>
  );
}

/** An outside page in a table row: only its site shows, as shop addresses are long; the whole address is the tooltip. */
export function SiteLink({ url, label }: { url: string; label: string }) {
  const href = safeHttpUrl(url);
  if (!href) return <ClampedText text={url} lines={1} />;
  const site = new URL(href).host.replace(/^www\./, '');
  return (
    <ChakraLink href={href} target="_blank" rel="noopener noreferrer" title={url} aria-label={`${site}: ${label}`} overflowWrap="anywhere">
      {site}<LuExternalLink />
    </ChakraLink>
  );
}

/** Values joined with a separator, skipping empty ones. */
export function joined(parts: (ReactNode | null | undefined | false)[], sep = ' · '): ReactNode {
  const present = parts.filter((p): p is ReactNode => p !== null && p !== undefined && p !== false && p !== '');
  return present.map((p, i) => <Fragment key={i}>{i > 0 && sep}{p}</Fragment>);
}
