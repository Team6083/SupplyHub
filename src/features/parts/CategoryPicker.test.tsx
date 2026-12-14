import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '../../api/partbook/generated/model';
import { renderUI } from '../../test/render';
import { CategoryPicker } from './CategoryPicker';

const cat = (id: string, name: string, parentId: string | null, ancestorIds: string[]): Category =>
  ({ id, name, parentId, ancestorIds, version: 1, description: '' }) as Category;
const all = [cat('hardware', 'Hardware', null, []), cat('fasteners', 'Fasteners', 'hardware', ['hardware']), cat('electronics', 'Electronics', null, [])];

function Harness({ onChange, initial = '' }: { onChange: (id: string) => void; initial?: string }) {
  const [value, setValue] = useState(initial);
  return <CategoryPicker label="Category" categories={all} value={value} onChange={(v) => { setValue(v); onChange(v); }} placeholder="Choose" clearLabel="All" />;
}

describe('CategoryPicker', () => {
  it('shows the chosen category as a path, and picks from the tree', async () => {
    const onChange = vi.fn();
    renderUI(<Harness onChange={onChange} initial="fasteners" />);
    const trigger = screen.getByRole('button', { name: 'Category' });
    expect(trigger.textContent).toBe('Hardware / Fasteners');
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByText('Electronics'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('electronics'));
    expect(screen.getByRole('button', { name: 'Category' }).textContent).toBe('Electronics');
  });

  it('clears the choice when a clear label is given', async () => {
    const onChange = vi.fn();
    renderUI(<Harness onChange={onChange} initial="electronics" />);
    fireEvent.click(screen.getByRole('button', { name: 'Category' }));
    fireEvent.click(await screen.findByRole('button', { name: 'All' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(''));
  });
});
