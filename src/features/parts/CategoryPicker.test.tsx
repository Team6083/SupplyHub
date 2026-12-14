import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '../../api/partbook/generated/model';
import { renderUI } from '../../test/render';
import { CategoryPicker } from './CategoryPicker';

const cat = (id: string, name: string, parentId: string | null, ancestorIds: string[]): Category =>
  ({ id, name, parentId, ancestorIds, version: 1, description: '' }) as Category;
const all = [cat('hardware', 'Hardware', null, []), cat('fasteners', 'Fasteners', 'hardware', ['hardware']), cat('electronics', 'Electronics', null, [])];

function Harness({ onChange, initial = '', clearable = false }: { onChange: (id: string) => void; initial?: string; clearable?: boolean }) {
  const [value, setValue] = useState(initial);
  return <CategoryPicker label="Category" categories={all} value={value} onChange={(v) => { setValue(v); onChange(v); }} placeholder="Choose" clearable={clearable} />;
}

const input = () => screen.getByRole('combobox', { name: 'Category' }) as HTMLInputElement;

describe('CategoryPicker', () => {
  it('shows the chosen category as its full path', () => {
    renderUI(<Harness onChange={vi.fn()} initial="fasteners" />);
    expect(input().value).toBe('Hardware / Fasteners');
  });

  it('lists every category by full path and filters by any part of any segment', async () => {
    const onChange = vi.fn();
    renderUI(<Harness onChange={onChange} />);
    fireEvent.focus(input());
    fireEvent.click(input());
    expect(await screen.findByRole('option', { name: 'Hardware / Fasteners' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Electronics' })).toBeTruthy();
    fireEvent.change(input(), { target: { value: 'fast' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Electronics' })).toBeNull());
    fireEvent.click(screen.getByRole('option', { name: 'Hardware / Fasteners' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('fasteners'));
  });

  it('clears the choice when clearable', async () => {
    const onChange = vi.fn();
    renderUI(<Harness onChange={onChange} initial="electronics" clearable />);
    fireEvent.click(screen.getByRole('button', { name: /clear/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(''));
  });
});
