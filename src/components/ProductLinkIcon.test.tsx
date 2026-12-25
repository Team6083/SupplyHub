import { ChakraProvider, defaultSystem } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductLinkIcon } from './ProductLinkIcon';

const show = (url: string | null) => render(<ChakraProvider value={defaultSystem}><ProductLinkIcon url={url} /></ChakraProvider>);

describe('ProductLinkIcon', () => {
  it('links to the page in a new tab, hidden from screen readers and the Tab key', () => {
    const { container } = show('https://shop.example.org/motor');
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://shop.example.org/motor');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('tabindex')).toBe('-1');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([null, 'javascript:alert(1)'])('shows nothing for %s', (url) => {
    expect(show(url).container.querySelector('a')).toBeNull();
  });
});
