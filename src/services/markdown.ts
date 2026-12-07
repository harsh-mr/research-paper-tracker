import { marked } from 'marked';
import DOMPurify from 'dompurify';

export const READING_NOTE_TEMPLATE = `## Problem & Motivation

- What gap or bottleneck does this paper address?

## Core Method & Architecture

- Key mechanism, algorithm, or system design:
- Why does this beat prior baselines?

## Key Empirical Results

- Datasets / benchmarks / scale:
- Headline numbers & ablations:

## Limitations & Open Questions

- Assumptions that may break in practice:
- Follow-up ideas to test:
`;

export function renderSafeMarkdown(markdown: string): string {
  if (!markdown.trim()) return '';
  const rawHtml = marked.parse(markdown, {
    async: false,
    gfm: true,
    breaks: true,
  });

  const clean = DOMPurify.sanitize(typeof rawHtml === 'string' ? rawHtml : '', {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
  });

  // Add safe external link attributes
  return clean.replace(/<a\s+([^>]*href=["']https?:\/\/[^"']+["'][^>]*)>/gi, (match, attrs: string) => {
    if (/target=/i.test(attrs)) return match;
    return `<a ${attrs} target="_blank" rel="noopener noreferrer">`;
  });
}
