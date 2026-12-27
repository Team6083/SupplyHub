import { Box, Center, HStack, Image } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import { LuImageOff, LuPackage } from 'react-icons/lu';
import { safeHttpUrl } from '../../lib/safeHttpUrl';

/** A part's images, its own or the effective ones. The older API has none. */
type Images = readonly { url: string; alt?: string | null }[] | null | undefined;

/** The URL of the image to show: the first one, and only over https (what the API takes). */
export function imageSrc(images: Images): string | undefined {
  const url = safeHttpUrl(images?.[0]?.url);
  return url?.startsWith('https:') ? url : undefined;
}

/** A list keeps a slot for the thumbnail in every row once one of them has an image, so that the names line up. */
export const hasImages = (images: readonly Images[]) => images.some((i) => imageSrc(i) !== undefined);

/**
 * A part's image in a square box of a fixed size, uncropped; a part icon without one. An empty `alt` is for beside the part's
 * name, where the picture is decorative.
 */
export function PartImage({ images, size, alt = '' }: { images: Images; size: string; alt?: string }) {
  const src = imageSrc(images);
  // Light under an image in dark mode too: drawings on a transparent background are usually dark.
  return (
    <Center data-part-image boxSize={size} flexShrink="0" rounded="md" overflow="hidden" bg={src ? 'gray.100' : 'bg.muted'}>
      {/* Keyed: another URL is tried again after one that failed. */}
      {/* An empty box would look like an image still loading. */}
      {src ? <Picture key={src} src={src} alt={alt} /> : <Box as="span" display="inline-flex" color="fg.subtle" fontSize="xl" aria-hidden><LuPackage /></Box>}
    </Center>
  );
}

function Picture({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <Box as="span" display="inline-flex" color="gray.500" {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}>
        <LuImageOff />
      </Box>
    );
  }
  // The images are on other people's hosts: they are not told which page asks.
  return <Image alt={alt} loading="lazy" referrerPolicy="no-referrer" src={src} boxSize="full" objectFit="contain" onError={() => setFailed(true)} />;
}

/** A row of a list of parts: its thumbnail left of `children`, or just `children` when the list has no `slot`. */
export function WithThumbnail({ images, slot, align = 'flex-start', children }: { images: Images; slot: boolean; align?: 'flex-start' | 'center'; children: ReactNode }) {
  if (!slot) return <>{children}</>;
  return (
    <HStack gap="3" align={align} w="full" minW="0">
      <PartImage images={images} size="11" />
      <Box flex="1" minW="0">{children}</Box>
    </HStack>
  );
}
