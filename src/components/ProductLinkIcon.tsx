import { Link } from '@chakra-ui/react';
import { LuExternalLink } from 'react-icons/lu';
import { safeHttpUrl } from '../lib/safeHttpUrl';

/**
 * Marks a name that links to its product page, so the link shows without hover. It goes beside the name, not inside
 * it, where a clamped name would cut it off. A second tap target for the same link: hidden from screen readers and
 * the Tab key, which already have the name.
 */
export function ProductLinkIcon({ url }: { url: string | null | undefined }) {
  const href = safeHttpUrl(url);
  if (!href) return null;
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer" aria-hidden tabIndex={-1} color="fg.muted" flexShrink={0} display="inline-flex" alignItems="center" justifyContent="center" h="1lh" minW="6">
      <LuExternalLink />
    </Link>
  );
}
