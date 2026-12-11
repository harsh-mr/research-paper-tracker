// Local Vite entry only. Run npm run dev and open /scripts/cover-review/index.html.
// Uses local fixtures, no network feed requests or user workspace writes.
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/jetbrains-mono';
import '../../src/styles/tokens.css';
import '../../src/styles/base.css';
import '../../src/styles/shell.css';
import '../../src/styles/components.css';
import '../../src/styles/editorial-deck.css';
import { buildFallbackTrendingFromDecks } from '../../src/services/trendingApi';
import { PaperSlide } from '../../src/components/PaperSlide';
import { normalizeTechFeedItems } from '../../src/services/techFeedApi';
import {
  buildCarouselSlides, computeReadTime, extractPaperBriefing, getDeckPalette,
  getDeckStyleVars, parseDailyDecksResponse,
} from '../../src/services/deckBuilder';
import daily from '../../data/daily-decks.json';
import tech from '../../data/tech-decks.json';
import './review.css';

const items = [
  ...buildFallbackTrendingFromDecks(parseDailyDecksResponse(daily)),
  ...normalizeTechFeedItems(tech.items as Parameters<typeof normalizeTechFeedItems>[0]),
];
const covers = items.map(item => {
  const briefing = extractPaperBriefing(item);
  const slides = buildCarouselSlides(briefing);
  const palette = getDeckPalette(item.topic, item.arxivId);
  const { authors } = item;
  const authorLine = authors[0] ? authors[0] + (authors.length > 1 ? ' et al.' : '') : item.orgName;
  return { item, briefing, slides, palette, authorLine };
});

function measure() {
  const results = [];
  for (const variant of ['A', 'B']) {
    const cards = [...document.querySelectorAll<HTMLElement>('[data-version="' + variant + '"] .post-slide')];
    const overflow: number[] = [];
    const small: number[] = [];
    const overlaps: number[] = [];
    let clipped = 0;
    cards.forEach((card, i) => {
      const gist = card.querySelector<HTMLElement>('.post-cover-gist');
      const art = card.querySelector<HTMLElement>('.brief-art');
      const heading = card.querySelector('.post-cover-headline')!.getBoundingClientRect();
      const metric = card.querySelector('.post-cover-metric-val')?.getBoundingClientRect();
      if (metric && heading.bottom > metric.top + 1) overlaps.push(i);
      if (gist && gist.scrollHeight > gist.clientHeight + 1) clipped++;
      if (art && art.clientHeight < 80) small.push(i);
      if (card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1 ||
          card.querySelector('.post-cover-bottom')!.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom + 1)
        overflow.push(i);
    });
    results.push({ variant, width: innerWidth, height: innerHeight, count: cards.length, overflow, overlaps, clipped, artBelow80px: small });
  }
  return results;
}

function Review() {
  const [index, select] = useState(0);
  const [version, setVersion] = useState('B');
  const [report, setReport] = useState('');
  useEffect(() => {
    const run = async () => {
      await document.fonts.ready;
      setReport(JSON.stringify(measure(), null, 2));
    };
    void run();
    window.addEventListener('resize', run);
    return () => window.removeEventListener('resize', run);
  }, []);
  return <>
    <div className="compare">
      {['A', 'B'].map(label => (
        <div className="flow-card-shell" data-version={label} key={label} data-selected={version === label}>
          {covers.map(({item, slides, briefing, palette, authorLine}, i) => (
            <div className="sample" key={item.arxivId} style={{...getDeckStyleVars(palette), visibility: i === index ? 'visible' : 'hidden'}}>
              <PaperSlide slide={slides[0]} briefing={briefing} isActive hasNext
                arxivId={item.arxivId} displayTitle={item.title} authorLine={authorLine}
                slideIndex={0} slideCount={slides.length} readTime={computeReadTime(slides.length)}
                coverMotif={palette.motif} briefCoverTopic={label === 'B' ? item.topic : undefined}
                onBrokenImage={() => {}} />
            </div>
          ))}
          <strong>{label === 'A' ? 'A · Original' : 'B · Illustrated'}</strong>
        </div>
      ))}
    </div>
    <nav aria-label="Compare covers">
      <div className="review-title">Cover review</div>
      <button onClick={() => select((index + covers.length - 1) % covers.length)}>Back</button>
      <select aria-label="Paper" value={index} onChange={e => select(+e.target.value)}>
        {items.map((item, i) => <option value={i} key={item.arxivId}>{i} · {item.topic} · {item.title}</option>)}
      </select>
      <button onClick={() => select((index + 1) % covers.length)}>Next</button>
      <button className="toggle" onClick={() => setVersion(version === 'A' ? 'B' : 'A')}>A/B</button>
      <details><summary>Checks</summary><pre>{report}</pre></details>
    </nav>
  </>;
}
createRoot(document.getElementById('review')!).render(<Review />);
