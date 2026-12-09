import type { PaperBullet } from '../types/paper';

export function stripLatex(raw: string): string {
  if (!raw) return '';
  let text = raw
    // Unwrap common text formatting macros recursively
    .replace(/\\(?:textbf|textit|emph|texttt|textrm|mathrm|textsf|underline|mbox)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:textbf|textit|emph|texttt|textrm|mathrm|textsf)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:cite|citep|citet|ref|eqref|label)\{[^}]*\}/g, '')
    .replace(/\\url\{([^}]*)\}/g, '$1')
    .replace(/\\href\{[^}]*\}\{([^{}]*)\}/g, '$1')
    .replace(/\\%/g, '%')
    .replace(/\\&/g, '&')
    .replace(/\\\$/g, '$')
    .replace(/\\_/g, '_')
    .replace(/\\#/g, '#')
    .replace(/\\times\b/g, '×')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\leq\b/g, '≤')
    .replace(/\\geq\b/g, '≥')
    .replace(/\\rightarrow\b|\\to\b/g, '→')
    // Strip inline math dollar signs while preserving expressions cleanly
    .replace(/\$([^$]{1,40})\$/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

const DANGLING_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'to',
  'for',
  'with',
  'whose',
  'around',
  'only',
  'by',
  'in',
  'on',
  'that',
  'which',
]);

function truncateSentence(text: string, maxLen = 145): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  let trimmed = (lastSpace > 48 ? slice.slice(0, lastSpace) : slice).replace(/[,:;.\s]+$/, '');
  const words = trimmed.split(' ');
  while (words.length > 5 && DANGLING_STOPWORDS.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  trimmed = words.join(' ').replace(/[,:;.\s]+$/, '');
  return `${trimmed}…`;
}

/** Discourse openers that only make sense after the previous sentence. */
const LEADING_CONNECTIVE_RE =
  /^(?:however|moreover|furthermore|additionally|in addition|consequently|therefore|thus|hence|nevertheless|nonetheless|meanwhile|instead|in contrast|by contrast|on the other hand|as a result|to this end|to address this|in particular|specifically|finally|further|also),?\s+/i;

/** "However, we show X." -> "We show X." so a sentence reads on its own. */
export function stripLeadingConnective(sentence: string): string {
  const stripped = sentence.replace(LEADING_CONNECTIVE_RE, '');
  if (stripped === sentence || stripped.length < 12) return sentence;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function splitSentences(text: string): string[] {
  const clean = stripLatex(text);
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => stripLeadingConnective(s.trim()))
    .filter((s) => s.length >= 24);
}

export function inferTopic(title: string, abstract: string, keywords: string[]): string {
  const hay = `${title} ${keywords.join(' ')} ${abstract.slice(0, 500)}`.toLowerCase();

  if (/\b(video|3d|4d|avatar|diffusion|image-to-video|world model|gaussian|rendering|vfx)\b/.test(hay)) {
    return 'Video & 3D';
  }
  if (/\b(agent|agentic|tool use|tool-use|coworker|multi-agent|autonomous|workflow|computer-use)\b/.test(hay)) {
    return 'Agents';
  }
  if (/\b(robot|embodied|vla|manipulation|locomotion|humanoid|control policy)\b/.test(hay)) {
    return 'Robotics';
  }
  if (/\b(kv cache|kv-cache|inference|serving|kernel|gpu|distributed|cuda|compiler|quantiz|throughput|latency|system|hardware)\b/.test(hay)) {
    return 'Systems';
  }
  if (/\b(vision|vlm|multimodal|segmentation|detection|object|ocr|image)\b/.test(hay)) {
    return 'Vision';
  }
  if (/\b(llm|language model|reasoning|token|attention|alignment|rlhf|pretrain|transformer)\b/.test(hay)) {
    return 'LLMs';
  }
  return 'AI Research';
}

function formatCompactCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export interface BulletDistillInput {
  title: string;
  abstract: string;
  aiSummary?: string;
  aiKeywords?: string[];
  githubRepo?: string;
  githubStars?: number;
  upvotes?: number;
  orgName?: string;
  hasDemoVideo?: boolean;
}

export function distillThreeBullets(input: BulletDistillInput): PaperBullet[] {
  const summarySentences = input.aiSummary ? splitSentences(input.aiSummary) : [];
  const abstractSentences = splitSentences(input.abstract);
  const allCandidates = [...summarySentences, ...abstractSentences];

  // Bullet 1: What — plain-English takeaway
  const introPattern = /\b(we introduce|we propose|we present|this paper|is a|framework|method|system|benchmark|decouples|bridges)\b/i;
  const whatCandidate =
    summarySentences[0] ??
    abstractSentences.find((s) => introPattern.test(s)) ??
    abstractSentences[0] ??
    stripLatex(input.title);
  const whatText = truncateSentence(whatCandidate, 210);

  // Bullet 2: How — concrete mechanism or benchmark outcome distinct from bullet 1
  const normalizedWhat = whatCandidate.slice(0, 40).toLowerCase();
  const mechPattern =
    /\b(achiev|outperform|reduc|improv|faster|train|benchmark|accurac|throughput|memory|pipeline|evaluat|combin|verif|coordinat|simulat|architect|optimiz|using|via|without|%|×|\d+x)\b/i;
  const redundantIntroRe =
    /^(we introduce|we propose|we present|in this paper,?\s+we|this paper (introduces|presents|proposes))\b/i;
  const remaining = allCandidates.filter(
    (s) => s !== whatCandidate && !s.slice(0, 40).toLowerCase().includes(normalizedWhat),
  );
  const nonIntroRemaining =
    summarySentences.length > 0
      ? remaining.filter((s) => !redundantIntroRe.test(s))
      : remaining;
  const nonQuestion = nonIntroRemaining.filter((s) => !s.endsWith('?'));
  const pool =
    nonQuestion.length > 0
      ? nonQuestion
      : nonIntroRemaining.length > 0
        ? nonIntroRemaining
        : remaining;

  const whatIdxInPool = abstractSentences.indexOf(whatCandidate);
  const laterSentences =
    whatIdxInPool >= 0
      ? pool.filter((s) => abstractSentences.indexOf(s) > whatIdxInPool)
      : pool;
  const preferredPool = laterSentences.length > 0 ? laterSentences : pool;

  const howCandidate =
    preferredPool.find((s) => mechPattern.test(s)) ??
    pool.find((s) => mechPattern.test(s)) ??
    preferredPool[0] ??
    pool[0] ??
    (input.aiKeywords && input.aiKeywords.length > 0
      ? `Built around ${input.aiKeywords.slice(0, 3).join(', ')}.`
      : 'Evaluated on standard domain benchmarks against baseline models.');
  const howText = truncateSentence(howCandidate, 210);

  // Bullet 3: Signal — code/stars/lab/demo/result cue
  const signalParts: string[] = [];
  if (input.githubRepo) {
    if (input.githubStars && input.githubStars > 0) {
      const starWord = input.githubStars === 1 ? 'star' : 'stars';
      signalParts.push(`Open-source code (${formatCompactCount(input.githubStars)} GitHub ${starWord})`);
    } else {
      signalParts.push('Open-source code available on GitHub');
    }
  }
  if (input.orgName) {
    signalParts.push(`By ${input.orgName}`);
  }
  if (input.hasDemoVideo) {
    signalParts.push('Includes author demo video');
  }
  if (input.upvotes && input.upvotes >= 5) {
    signalParts.push(`${input.upvotes} community upvotes`);
  }

  let signalText = '';
  if (signalParts.length > 0) {
    signalText = truncateSentence(signalParts.join(' · '), 145);
  } else {
    const resultCandidate = remaining.find((s) => s !== howCandidate);
    signalText = resultCandidate
      ? truncateSentence(resultCandidate, 210)
      : 'Fresh arXiv release ready for quick preview or PDF deep-dive.';
  }

  return [
    { kind: 'what', label: 'What', text: whatText },
    { kind: 'how', label: 'How', text: howText },
    { kind: 'signal', label: 'Signal', text: signalText },
  ];
}
