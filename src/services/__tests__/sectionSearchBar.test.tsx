import { act, createRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SectionSearchBar, type SectionSearchBarProps } from '../../components/SectionSearchBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, nextValue: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, nextValue);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SectionSearchBar', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    document.body.innerHTML = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    vi.restoreAllMocks();
  });

  function renderBar(overrides: Partial<SectionSearchBarProps> = {}) {
    const props: SectionSearchBarProps = {
      id: 'feed-section-search',
      sectionLabel: 'Feed',
      placeholder: 'Search Feed papers, authors, arXiv IDs…',
      ariaLabel: 'Search Feed',
      value: '',
      resultCount: 0,
      totalCount: 42,
      onChange: vi.fn(),
      onClear: vi.fn(),
      onEscape: vi.fn(),
      ...overrides,
    };

    return act(async () => {
      root.render(<SectionSearchBar {...props} />);
    }).then(() => props);
  }

  it('renders accessible label, placeholder, and hides clear button & status when empty', async () => {
    await renderBar();

    const label = container.querySelector<HTMLLabelElement>('label.sr-only');
    expect(label).not.toBeNull();
    expect(label?.htmlFor).toBe('feed-section-search');
    expect(label?.textContent).toBe('Search Feed');

    const input = container.querySelector<HTMLInputElement>('input#feed-section-search.section-search-input');
    expect(input).not.toBeNull();
    expect(input?.type).toBe('search');
    expect(input?.placeholder).toBe('Search Feed papers, authors, arXiv IDs…');
    expect(input?.getAttribute('aria-label')).toBe('Search Feed');
    expect(input?.value).toBe('');

    expect(container.querySelector('.section-search-desktop')).not.toBeNull();
    expect(container.querySelector('.section-search-icon')).not.toBeNull();
    expect(container.querySelector('.section-search-clear')).toBeNull();
    expect(container.querySelector('.section-query-status')).toBeNull();
  });

  it('calls onChange when typing into the search input', async () => {
    const onChange = vi.fn();
    await renderBar({ onChange });

    const input = container.querySelector<HTMLInputElement>('input#feed-section-search')!;
    await act(async () => {
      setInputValue(input, 'diffusion');
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('diffusion');
  });

  it('renders query chip, result count, and clear button when value is non-empty', async () => {
    await renderBar({
      sectionLabel: 'Radar',
      value: '  speculative decoding  ',
      resultCount: 3,
      totalCount: 19,
    });

    const clearBtn = container.querySelector<HTMLButtonElement>('button.section-search-clear');
    expect(clearBtn).not.toBeNull();
    expect(clearBtn?.getAttribute('aria-label')).toBe('Clear Radar search');

    const status = container.querySelector<HTMLDivElement>('.section-query-status');
    expect(status).not.toBeNull();
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.getAttribute('aria-live')).toBe('polite');

    const countEl = status?.querySelector<HTMLSpanElement>('.section-query-count');
    expect(countEl?.textContent).toBe('3 of 19 in Radar');

    const chipBtn = status?.querySelector<HTMLButtonElement>('button.section-query-chip');
    expect(chipBtn).not.toBeNull();
    expect(chipBtn?.getAttribute('aria-label')).toBe('Clear search query speculative decoding');
    expect(chipBtn?.querySelector('span')?.textContent).toBe('speculative decoding');
  });

  it('shows clear button for whitespace-only value without rendering query status chip', async () => {
    await renderBar({ value: '   ', resultCount: 42, totalCount: 42 });

    expect(container.querySelector('button.section-search-clear')).not.toBeNull();
    expect(container.querySelector('.section-query-status')).toBeNull();
  });

  it('calls onClear and focuses inputRef when desktop Clear button is clicked, and calls onClear from query chip', async () => {
    const onClear = vi.fn();
    const inputRef = createRef<HTMLInputElement | null>();

    await renderBar({
      sectionLabel: 'Library',
      value: 'attention',
      resultCount: 5,
      totalCount: 28,
      inputRef,
      onClear,
    });

    const clearBtn = container.querySelector<HTMLButtonElement>('button.section-search-clear')!;
    await act(async () => {
      clearBtn.click();
    });

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(inputRef.current);

    const chipBtn = container.querySelector<HTMLButtonElement>('button.section-query-chip')!;
    await act(async () => {
      chipBtn.click();
    });

    expect(onClear).toHaveBeenCalledTimes(2);
  });

  it('handles Escape: clears and stops propagation when non-empty, blurs and calls onEscape when empty', async () => {
    const onClear = vi.fn();
    const onEscape = vi.fn();
    const parentKeyDown = vi.fn();

    function Harness() {
      const [query, setQuery] = useState('transformer');
      return (
        <div onKeyDown={parentKeyDown}>
          <SectionSearchBar
            id="harness-search"
            sectionLabel="Feed"
            placeholder="Search Feed…"
            ariaLabel="Search Feed"
            value={query}
            resultCount={2}
            totalCount={10}
            onChange={setQuery}
            onClear={() => {
              onClear();
              setQuery('');
            }}
            onEscape={onEscape}
          />
        </div>
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const input = container.querySelector<HTMLInputElement>('input#harness-search')!;
    input.focus();
    expect(document.activeElement).toBe(input);

    // 1. Escape when non-empty: prevents default, stops propagation, calls onClear, does NOT call onEscape
    const nonEmptyEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      input.dispatchEvent(nonEmptyEscape);
    });

    expect(nonEmptyEscape.defaultPrevented).toBe(true);
    expect(parentKeyDown).not.toHaveBeenCalled();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onEscape).not.toHaveBeenCalled();
    expect(input.value).toBe('');

    // 2. Escape when empty: blurs input and calls onEscape without calling onClear again
    const emptyEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      input.dispatchEvent(emptyEscape);
    });

    expect(document.activeElement).not.toBe(input);
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
