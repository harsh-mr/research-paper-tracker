import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BriefCoverArt } from '../../components/BriefCoverArt';
import { hashString } from '../coverSeed';

const topics = ['Agents', 'LLMs', 'Vision', 'Systems', 'Robotics', 'Video & 3D', 'AI Research'];
const render = (topic: string, id = '2612.17181') =>
  renderToStaticMarkup(<BriefCoverArt topic={topic} id={id} />);

describe('Briefs cover illustrations', () => {
  it('preserves the palette seed algorithm', () => {
    expect(hashString('hello')).toBe(0x4f9f2cab);
  });

  it('distinguishes topics and falls back to the abstract illustration', () => {
    expect(new Set(topics.map(topic => render(topic))).size).toBe(topics.length);
    expect(render('Unknown')).toBe(render('AI Research'));
  });

  it.each(topics)('keeps %s deterministic, decorative and self-contained', topic => {
    const svg = render(topic);
    expect(svg).toBe(render(topic));
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('focusable="false"');
    expect(svg).not.toMatch(/NaN|Infinity|<image|<animate|href=| id=/);
    expect(svg.length).toBeLessThan(30000);
    expect(new Set(['1', '2', '3', '4'].map(id => render(topic, id))).size).toBeGreaterThan(1);
  });
});
