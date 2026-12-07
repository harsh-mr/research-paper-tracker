import { describe, expect, it } from 'vitest';
import { extractMetadataFromHtml, validateExternalHttpsUrl } from '../../../shared/metaParser';

describe('metaParser', () => {
  it('extracts Highwire/Google Scholar citation meta tags and resolves relative PDF URLs', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Fallback Title</title>
          <meta name="citation_title" content="Scalable &amp; Understandable Consensus" />
          <meta content="Diego Ongaro" name="citation_author" />
          <meta name="citation_author" content="John Ousterhout" />
          <meta name="citation_publication_date" content="2014/6/19" />
          <meta name="citation_conference_title" content="USENIX ATC 2014" />
          <meta name="citation_doi" content="10.5555/2643634.2643666" />
          <meta name="citation_pdf_url" content="/papers/raft.pdf" />
          <meta name="citation_abstract" content="Raft decomposes consensus &mdash; clearly." />
        </head>
      </html>
    `;

    const meta = extractMetadataFromHtml(html, 'https://usenix.org/conference/atc14/raft');
    expect(meta).toMatchObject({
      title: 'Scalable & Understandable Consensus',
      authors: ['Diego Ongaro', 'John Ousterhout'],
      publishedDate: '2014-06-19',
      year: 2014,
      venue: 'USENIX ATC 2014',
      doi: '10.5555/2643634.2643666',
      pdfUrl: 'https://usenix.org/papers/raft.pdf',
      abstract: 'Raft decomposes consensus — clearly.',
    });
  });

  it('rejects non-HTTPS, localhost, and private/metadata IP addresses', () => {
    expect(validateExternalHttpsUrl('https://arxiv.org/abs/1706.03762').hostname).toBe('arxiv.org');
    expect(() => validateExternalHttpsUrl('http://arxiv.org/abs/1706.03762')).toThrow();
    expect(() => validateExternalHttpsUrl('https://localhost:8788/api')).toThrow();
    expect(() => validateExternalHttpsUrl('https://127.0.0.1/admin')).toThrow();
    expect(() => validateExternalHttpsUrl('https://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validateExternalHttpsUrl('https://10.0.0.5/secret')).toThrow();
    expect(() => validateExternalHttpsUrl('https://192.168.1.1/')).toThrow();
    expect(() => validateExternalHttpsUrl('https://[::1]/')).toThrow();
    expect(() => validateExternalHttpsUrl('https://metadata.internal/')).toThrow();
  });
});
