import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { PartPage } from '../../pages/PartPage';
import { meAnswer, renderWithApi } from '../../test/fakeApi';
import { PART_FILE } from './partFile.fixture';

vi.mock('../../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(async () => {
  await i18n.changeLanguage('en');
  await import('./SuggestForm');
});

const at = '2026-01-01T00:00:00Z';
const id = (n: string) => n.repeat(24);
const own = (key: string) => ({ source: 'sample', key, path: `${key}.yaml` });
const category = (n: string, name: string, managedBy: ReturnType<typeof own> | null) =>
  ({ id: id(n), name, managedBy, parentId: null, ancestorIds: [], version: 1, description: '', createdAt: at, updatedAt: at });
const template = (n: string, key: string, name: string, type: string, unit: string | null) =>
  ({ id: id(n), name, type, unit, choices: [], description: '', managedBy: own(key), version: 1, createdAt: at, updatedAt: at });

const part = {
  id: 'p1', version: 2, name: 'L 型支架 – M3', description: '鋁合金／陽極處理，兩孔。', categoryId: id('a'), unit: null, trackingMode: 'quantity', isTemplate: false,
  variantOfId: 'p0', variantParameters: [], isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active',
  parameters: [{ templateId: id('c'), value: '10.0', unit: 'mm' }, { templateId: id('d'), value: '0805', unit: null }, { templateId: id('e'), value: 'no', unit: null }],
  effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at,
  managedBy: { source: 'sample', key: 'bracket-m3', path: 'parts/L brackets/M3.yaml' },
};

const routes = {
  'GET /me': meAnswer({ isMaintainer: true }),
  'GET /parts/p1': part,
  'GET /parts/p0': { ...part, id: 'p0', variantOfId: null, isTemplate: true, variantParameters: [id('g')], parameters: [{ templateId: id('f'), value: 'Aluminium', unit: null }] },
  'GET /external-sources/sample': { name: 'sample', url: 'https://github.com/example-org/parts/blob/main', version: 1 },
  'GET /categories': { items: [category('a', 'Brackets', own('brackets')), category('b', 'Shelf supports', null)] },
  [`GET /categories/${id('a')}/parameters`]: { items: [{ templateId: id('c'), required: false }, { templateId: id('f'), required: false }] },
  'GET /parts/p1/variants': { items: [], nextCursor: null },
  'GET /parameter-templates': {
    items: [
      template('c', 'length', 'Length', 'number', 'mm'), template('d', 'size-code', 'Size code', 'text', null),
      template('e', 'coated', 'Coating', 'text', null), template('f', 'material', 'Material', 'text', null),
      template('g', 'finish', 'Finish', 'text', null),
    ],
  },
  'GET /units': { items: [{ symbol: 'mm', category: 'length', aliases: [], isBase: false }] },
  'GET /parts/p1/manufacturer-parts': { items: [] },
  'GET /parts/p1/supplier-parts': { items: [] },
};

const RAW = 'https://raw.githubusercontent.com/example-org/parts/main/parts/L%20brackets/M3.yaml';
const sourceFetch = vi.fn<typeof fetch>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const answer = (content: string, status = 200) => () => Promise.resolve(new Response(content, { status }));

beforeEach(() => {
  sourceFetch.mockReset().mockImplementation(answer(PART_FILE));
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', sourceFetch);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function page(over: Record<string, unknown> = {}) {
  return renderWithApi(
    <MemoryRouter initialEntries={['/parts/p1']}>
      <Routes><Route path="/parts/:id" element={<PartPage />} /></Routes>
    </MemoryRouter>,
    { ...routes, ...over },
  );
}

async function open() {
  fireEvent.click(await screen.findByRole('button', { name: 'Suggest a change' }));
  return within(await screen.findByRole('dialog'));
}
const nameInput = (dialog: ReturnType<typeof within>) => dialog.findByLabelText(/^Name/) as Promise<HTMLInputElement>;
const review = (dialog: ReturnType<typeof within>) => fireEvent.click(dialog.getByRole('button', { name: 'Review change' }));
const changes = async (dialog: ReturnType<typeof within>) => (await dialog.findByRole('region', { name: 'Changes to the file' })).textContent!;

describe('Suggest a change', () => {
  it.each([
    ['not on GitHub', { 'GET /external-sources/sample': { name: 'sample', url: 'https://git.example.org/parts/blob/main', version: 1 } }],
    ['without a URL', { 'GET /external-sources/sample': { name: 'sample', url: null, version: 1 } }],
    ['shown to someone who cannot write', { 'GET /me': meAnswer() }],
  ])('is not offered for a source %s', async (_, over) => {
    const { qc } = page(over);
    await screen.findByRole('heading', { level: 1 });
    await screen.findAllByText('Managed in git');
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: 'Suggest a change' })).toBeNull();
    expect(sourceFetch).not.toHaveBeenCalled();
  });

  it('has no image fields: files have no images', async () => {
    page();
    const dialog = await open();
    await nameInput(dialog);
    expect(dialog.queryByLabelText('Image link')).toBeNull();
    expect(dialog.queryByLabelText('Image description')).toBeNull();
  });

  it('reads the file without token, cookie or referrer', async () => {
    page();
    await nameInput(await open());
    expect(sourceFetch).toHaveBeenCalledWith(RAW, expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' }));
    expect(sourceFetch.mock.calls[0]![1]).not.toHaveProperty('headers');
  });

  it('says when the file cannot be read, links to it and retries', async () => {
    sourceFetch.mockImplementation(answer('404: Not Found', 404));
    page();
    const dialog = await open();
    expect((await dialog.findByRole('alert')).textContent).toContain('may be private');
    expect(dialog.getByRole('link', { name: 'Open the file' }).getAttribute('href')).toBe('https://github.com/example-org/parts/blob/main/parts/L%20brackets/M3.yaml');
    sourceFetch.mockImplementation(answer(PART_FILE));
    fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
    expect((await nameInput(dialog)).value).toBe('L 型支架 – M3');
  });

  it.each([
    ['of another record', PART_FILE.replace('key: bracket-m3\n', 'key: other\n'), 'belongs to another record'],
    ['that is not YAML', 'key: "a\n', 'not valid YAML'],
    ['with anchors', 'key: bracket-m3\nname: &a x\n', 'cannot be edited here, such as anchors'],
  ])('refuses a file %s', async (_, content, message) => {
    sourceFetch.mockImplementation(answer(content));
    page();
    const dialog = await open();
    expect((await dialog.findByRole('alert')).textContent).toContain(message);
    expect(dialog.queryByRole('button', { name: 'Review change' })).toBeNull();
  });

  it('offers nothing to take away when nothing changed', async () => {
    page();
    const dialog = await open();
    await nameInput(dialog);
    expect(dialog.queryByText(/not live yet/)).toBeNull();
    review(dialog);
    expect(await dialog.findByText(/Nothing was changed/)).toBeTruthy();
    for (const name of ['Download patch', 'Copy patch', '1. Copy new content']) expect(dialog.queryByRole('button', { name })).toBeNull();
  });

  it('fills the form from the file, and says that it is ahead of the app', async () => {
    sourceFetch.mockImplementation(answer(PART_FILE.replace('name: L 型支架 – M3', 'name: Newer name')));
    page();
    const dialog = await open();
    expect((await nameInput(dialog)).value).toBe('Newer name');
    expect(dialog.getByText(/not live yet/)).toBeTruthy();
  });

  it('reviews a change, keeps the input on Back, and gives the patch and the content', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x'));
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    const { calls } = page();
    const dialog = await open();
    fireEvent.change(await nameInput(dialog), { target: { value: 'New name' } });
    fireEvent.change(dialog.getByLabelText('Length'), { target: { value: '12' } });
    review(dialog);
    const diff = await changes(dialog);
    expect(diff).toContain('-name: L 型支架 – M3 # shown in lists');
    expect(diff).toContain('+name: New name # shown in lists');
    expect(diff).toContain('+    value: 12 # nominal');
    expect(dialog.getByText(/Nothing has been saved here/)).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
    expect((await nameInput(dialog)).value).toBe('New name');
    expect((dialog.getByLabelText('Length') as HTMLInputElement).value).toBe('12');
    review(dialog);

    fireEvent.click(await dialog.findByRole('button', { name: 'Download patch' }));
    expect(saved).toEqual(['bracket-m3.patch']);
    const patch = await blobs[0]!.text();
    expect(patch).toContain('--- a/parts/L brackets/M3.yaml\t\n+++ b/parts/L brackets/M3.yaml\t\n');
    expect(dialog.getByText("git apply -- 'bracket-m3.patch'")).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Copy patch' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(patch));

    expect(dialog.queryByRole('link', { name: /Open GitHub/ })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: '1. Copy new content' }));
    const link = await dialog.findByRole('link', { name: /Open GitHub/ });
    expect(link.getAttribute('href')).toBe('https://github.com/example-org/parts/edit/main/parts/L%20brackets/M3.yaml');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // Comments and the fields this app does not edit are all still there.
    expect(writeText).toHaveBeenLastCalledWith(PART_FILE.replace('name: L 型支架 – M3', 'name: New name').replace('value: 10.0', 'value: 12'));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('shows the text to copy by hand when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    page();
    const dialog = await open();
    fireEvent.change(await nameInput(dialog), { target: { value: 'New name' } });
    review(dialog);
    for (const [button, content] of [['Copy patch', '+name: New name'], ['Copy command', "git apply -- 'bracket-m3.patch'"], ['1. Copy new content', 'name: New name']]) {
      fireEvent.click(await dialog.findByRole('button', { name: button }));
      const area = await dialog.findByRole('textbox', { name: button }) as HTMLTextAreaElement;
      expect(area.value).toContain(content);
    }
  });

  it('offers only categories and parameters of the source, keeps a variant\'s category and hints the inherited value', async () => {
    page({ 'GET /parts/p0': { ...routes['GET /parts/p0'], variantParameters: [id('f')] } });
    const dialog = await open();
    await nameInput(dialog);
    const category = dialog.getByRole('combobox', { name: /Category/ }) as HTMLInputElement;
    expect(category.disabled).toBe(true);
    expect((dialog.getByLabelText('Material') as HTMLInputElement).placeholder).toBe('Aluminium');
  });

  it('offers a variant what its template part lists and what the file already has, nothing else', async () => {
    page();
    const dialog = await open();
    await nameInput(dialog);
    expect(await dialog.findByLabelText('Finish')).toBeTruthy();
    expect(dialog.getByLabelText('Length')).toBeTruthy();
    // In the category, but inherited from the template part.
    expect(dialog.queryByLabelText('Material')).toBeNull();
  });

  const listingFile = PART_FILE.replace('variantOf: bracket\n', 'isTemplate: true\nvariantParameters:\n  - material # per size\n');
  const listingPart = { ...part, variantOfId: null, isTemplate: true, variantParameters: [id('f')] };

  it('does not offer a template part what its variants fill in, and leaves the list as it is', async () => {
    sourceFetch.mockImplementation(answer(listingFile));
    page({ 'GET /parts/p1': listingPart });
    const dialog = await open();
    await nameInput(dialog);
    expect(dialog.getByLabelText('Length')).toBeTruthy();
    expect(dialog.queryByLabelText('Material')).toBeNull();
    fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'New name' } });
    review(dialog);
    const diff = await changes(dialog);
    expect(diff).not.toContain('-variantParameters');
    expect(diff).not.toContain('-  - material');
  });

  it('takes the list out of the file when the part stops being a template', async () => {
    sourceFetch.mockImplementation(answer(listingFile));
    page({ 'GET /parts/p1': listingPart });
    const dialog = await open();
    await nameInput(dialog);
    fireEvent.click(dialog.getByRole('checkbox', { name: /Template part/ }));
    expect(await dialog.findByLabelText('Material')).toBeTruthy();
    review(dialog);
    const diff = await changes(dialog);
    expect(diff).toContain('-variantParameters:');
    expect(diff).toContain('-  - material # per size');
  });

  it.each([
    ['the same list', [id('f')], false],
    ['another list', [id('g')], true],
  ])('compares the list with the app\'s: %s', async (_, variantParameters, ahead) => {
    sourceFetch.mockImplementation(answer('key: bracket-m3\nname: x\ncategory: brackets\nisTemplate: true\nvariantParameters: [material]\n'));
    page({ 'GET /parts/p1': { ...listingPart, name: 'x', description: '', parameters: [], variantParameters } });
    const dialog = await open();
    await nameInput(dialog);
    expect(!!dialog.queryByText(/not live yet/)).toBe(ahead);
  });

  it('does not offer a category of elsewhere, and keeps values when the category changes', async () => {
    sourceFetch.mockImplementation(answer(PART_FILE.replace('variantOf: bracket\n', '')));
    page();
    const dialog = await open();
    await nameInput(dialog);
    const input = dialog.getByRole('combobox', { name: /Category/ });
    fireEvent.focus(input);
    fireEvent.click(input);
    expect(await screen.findByRole('option', { name: 'Brackets' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Shelf supports' })).toBeNull();
    expect(dialog.getByText(/Only categories of the same git source/)).toBeTruthy();
    expect((dialog.getByLabelText('Length') as HTMLInputElement).value).toBe('10.0');
    expect((dialog.getByLabelText('Size code') as HTMLInputElement).value).toBe('0805');
  });

  it('keeps keys the app does not know yet, shown as they are', async () => {
    sourceFetch.mockImplementation(answer(PART_FILE.replace('category: brackets', 'category: new-category').replace('template: coated', 'template: new-template').replace('variantOf: bracket\n', '')));
    page();
    const dialog = await open();
    await nameInput(dialog);
    expect((dialog.getByRole('combobox', { name: /Category/ }) as HTMLInputElement).value).toBe('new-category');
    expect((dialog.getByLabelText('new-template') as HTMLInputElement).value).toBe('no');
    fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'New name' } });
    review(dialog);
    const region = await dialog.findByRole('region', { name: 'Changes to the file' });
    // Only the name's line changes: the keys the app does not know are left as they are.
    const edited = [...region.querySelectorAll('pre > span')].map((line) => line.textContent!).filter((line) => /^[+-]/.test(line));
    expect(edited).toEqual(['-name: L 型支架 – M3 # shown in lists', '+name: New name # shown in lists']);
    fireEvent.click(dialog.getByRole('button', { name: '1. Copy new content' }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const written = writeText.mock.lastCall![0];
    expect(written).toContain('category: new-category\n');
    expect(written).toContain('template: new-template\n    value: no\n');
  });
});
