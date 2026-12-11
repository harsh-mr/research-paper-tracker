import { useRef, type KeyboardEvent } from 'react';
import type React from 'react';
import { Search, X } from 'lucide-react';

export interface SectionSearchBarProps {
  id: string;
  sectionLabel: string; // e.g. 'Feed', 'Radar', 'Library'
  placeholder: string;
  ariaLabel: string;
  value: string;
  resultCount: number;
  totalCount: number;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onClear: () => void;
  onEscape?: () => void;
}

export function SectionSearchBar({
  id,
  sectionLabel,
  placeholder,
  ariaLabel,
  value,
  resultCount,
  totalCount,
  inputRef,
  onChange,
  onClear,
  onEscape,
}: SectionSearchBarProps) {
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const resolvedInputRef = inputRef ?? internalInputRef;
  const trimmedValue = value.trim();

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return;
    if (value.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      onClear();
    } else {
      e.currentTarget.blur();
      onEscape?.();
    }
  };

  return (
    <div className="section-search-bar">
      <div className="section-search-desktop">
        <label htmlFor={id} className="sr-only">
          {ariaLabel}
        </label>
        <Search size={15} className="section-search-icon" aria-hidden="true" />
        <input
          ref={resolvedInputRef}
          id={id}
          type="search"
          className="section-search-input"
          placeholder={placeholder}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        {value.length > 0 && (
          <button
            type="button"
            className="section-search-clear"
            aria-label={`Clear ${sectionLabel} search`}
            onClick={() => {
              onClear();
              resolvedInputRef.current?.focus();
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {trimmedValue.length > 0 && (
        <div className="section-query-status" role="status" aria-live="polite">
          <span className="section-query-count">
            {resultCount} of {totalCount} in {sectionLabel}
          </span>
          <button
            type="button"
            className="section-query-chip"
            onClick={onClear}
            aria-label={`Clear search query ${trimmedValue}`}
          >
            <span>{trimmedValue}</span>
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export default SectionSearchBar;
