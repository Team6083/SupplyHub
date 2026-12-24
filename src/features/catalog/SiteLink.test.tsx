import { ChakraProvider, defaultSystem } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SiteLink } from './display';

const show = (url: string) => render(<ChakraProvider value={defaultSystem}><SiteLink url={url} label="Open in a new tab" /></ChakraProvider>);

describe('SiteLink', () => {
  it('shows the site only and links to the whole address', () => {
    const url = 'https://www.shop.example.org/products/2-5-in-motor?variant=44497393713324';
    show(url);
    const link = screen.getByRole('link', { name: 'shop.example.org: Open in a new tab' });
    expect(link.textContent).toBe('shop.example.org');
    expect(link.getAttribute('href')).toBe(url);
    expect(link.getAttribute('title')).toBe(url);
  });

  it('does not link anything but http(s)', () => {
    show('javascript:alert(1)');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy();
  });
});
