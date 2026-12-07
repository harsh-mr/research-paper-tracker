import { describe, expect, it } from 'vitest';
import { distillThreeBullets, inferTopic, stripLatex } from '../paperSummary';

describe('paperSummary', () => {
  it('strips LaTeX formatting and escapes cleanly', () => {
    const raw =
      'We propose \\textbf{UrbanAtlas}, improving by 35.9\\% over \\textit{Qwen3-VL} with $O(n^2)$ bounds \\cite{liu2025}.';
    expect(stripLatex(raw)).toBe(
      'We propose UrbanAtlas, improving by 35.9% over Qwen3-VL with O(n^2) bounds.',
    );
  });

  it('infers clear domain topics from title and keywords', () => {
    expect(
      inferTopic('InterPlay: Flexible Video Generation', 'Physics simulator for I2V models.', [
        'video generation',
      ]),
    ).toBe('Video & 3D');
    expect(
      inferTopic('ORGWorld: Benchmarking AI Agents as Collaborative Coworkers', '', ['multi-agent']),
    ).toBe('Agents');
    expect(
      inferTopic('PagedAttention: Efficient KV-Cache Memory Management for Serving', '', ['gpu']),
    ).toBe('Systems');
  });

  it('distills three distinct concise bullets including code and star signal', () => {
    const bullets = distillThreeBullets({
      title: 'Inverse VFX: Recovering Executable Effect Trees',
      abstract:
        'We present Inverse VFX, a pipeline that turns input videos into editable effect trees. Experiments achieve 4x faster rendering across 120 scenes.',
      aiSummary:
        'Inverse VFX turns raw text and video prompts into editable visual effect graphs automatically.',
      aiKeywords: ['video editing', 'effect trees'],
      githubRepo: 'https://github.com/OpenDCAI/GameFactory-3A',
      githubStars: 1626,
      upvotes: 24,
      orgName: 'PekingUniversity',
      hasDemoVideo: true,
    });

    expect(bullets).toHaveLength(3);
    expect(bullets[0].kind).toBe('what');
    expect(bullets[0].text).toContain('Inverse VFX turns raw text');
    expect(bullets[1].kind).toBe('how');
    expect(bullets[1].text).toContain('4x faster');
    expect(bullets[2].kind).toBe('signal');
    expect(bullets[2].text).toContain('1.6k GitHub stars');
    expect(bullets[2].text).toContain('PekingUniversity');
    expect(bullets[2].text).toContain('demo video');
  });
});
