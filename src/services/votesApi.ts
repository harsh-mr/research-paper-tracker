export interface PaperCommunityCounts {
  upvotes: number;
  saves: number;
}

export interface CommunityVotesResponse {
  enabled: boolean;
  counts: Record<string, PaperCommunityCounts>;
}

export interface CommunityActionResponse {
  enabled: boolean;
  arxivId: string;
  upvotes: number;
  saves: number;
}

const CLIENT_ID_STORAGE_KEY = 'offprint_client_id';
const VOTER_TOKEN_STORAGE_KEY = 'offprint_voter_token';
const CANONICAL_ARXIV_RE = /^[a-z0-9.\-/]{4,36}$/;

let memoryFallbackClientId = '';
let memoryFallbackVoterToken = '';

export function _resetVoterTokenFallbackForTest(): void {
  memoryFallbackVoterToken = '';
}

export function normalizeCanonicalArxivId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^arxiv:/, '')
    .replace(/v\d+$/, '');
  return CANONICAL_ARXIV_RE.test(clean) ? clean : '';
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length >= 8 && existing.length <= 80) {
      return existing;
    }
    const created = generateClientUuid();
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    if (!memoryFallbackClientId) {
      memoryFallbackClientId = generateClientUuid();
    }
    return memoryFallbackClientId;
  }
}

function getStoredVoterToken(): string {
  try {
    const existing = localStorage.getItem(VOTER_TOKEN_STORAGE_KEY);
    return existing ? existing.trim() : '';
  } catch {
    return memoryFallbackVoterToken;
  }
}

function storeVoterToken(token: unknown): string {
  if (typeof token !== 'string') return '';
  const trimmed = token.trim();
  if (!trimmed) return '';
  try {
    localStorage.setItem(VOTER_TOKEN_STORAGE_KEY, trimmed);
  } catch {
    memoryFallbackVoterToken = trimmed;
  }
  return trimmed;
}

/** The votes endpoint reads at most this many IDs per request. */
const VOTES_BATCH_SIZE = 100;

export async function fetchCommunityCounts(
  arxivIds: string[],
): Promise<CommunityVotesResponse> {
  const canonicalIds = Array.from(
    new Set(arxivIds.map((id) => normalizeCanonicalArxivId(id)).filter(Boolean)),
  );

  if (canonicalIds.length === 0) {
    return { enabled: false, counts: {} };
  }

  const batches: string[][] = [];
  for (let i = 0; i < canonicalIds.length; i += VOTES_BATCH_SIZE) {
    batches.push(canonicalIds.slice(i, i + VOTES_BATCH_SIZE));
  }

  let results: CommunityVotesResponse[];
  if (batches.length > 1 && !getStoredVoterToken()) {
    const first = await fetchCommunityCountsBatch(batches[0]);
    const rest = await Promise.all(batches.slice(1).map((ids) => fetchCommunityCountsBatch(ids)));
    results = [first, ...rest];
  } else {
    results = await Promise.all(batches.map((ids) => fetchCommunityCountsBatch(ids)));
  }

  const enabled = results.some((r) => r.enabled);
  const counts: Record<string, PaperCommunityCounts> = {};
  for (const r of results) Object.assign(counts, r.counts);
  return { enabled, counts };
}

async function fetchCommunityCountsBatch(
  canonicalIds: string[],
): Promise<CommunityVotesResponse> {
  try {
    const res = await fetch(
      `/api/votes?ids=${encodeURIComponent(canonicalIds.join(','))}`,
      {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
      },
    );
    if (!res.ok) {
      return { enabled: false, counts: {} };
    }
    const data = (await res.json()) as Partial<CommunityVotesResponse> & {
      voterToken?: unknown;
    };
    if (!data || typeof data.enabled !== 'boolean') {
      return { enabled: false, counts: {} };
    }
    storeVoterToken(data.voterToken);
    return {
      enabled: data.enabled,
      counts: data.counts && typeof data.counts === 'object' ? data.counts : {},
    };
  } catch {
    return { enabled: false, counts: {} };
  }
}

async function mintVoterTokenFromServer(): Promise<string> {
  try {
    const res = await fetch('/api/votes?mint=1', {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { voterToken?: unknown };
    return storeVoterToken(data?.voterToken);
  } catch {
    return '';
  }
}

export async function postCommunityAction(
  arxivId: string,
  action: 'upvote' | 'save',
  active: boolean,
  turnstileToken?: string,
): Promise<CommunityActionResponse | null> {
  const canonicalId = normalizeCanonicalArxivId(arxivId);
  if (!canonicalId) return null;

  const sendPost = (voterToken: string): Promise<Response> =>
    fetch('/api/votes', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        arxivId: canonicalId,
        action,
        active,
        clientId: getOrCreateClientId(),
        ...(voterToken ? { voterToken } : {}),
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    });

  try {
    let res = await sendPost(getStoredVoterToken());
    if (res.status === 403) {
      let errData: { code?: unknown } | null = null;
      try {
        errData = (await res.json()) as { code?: unknown };
      } catch {
        errData = null;
      }
      if (errData?.code !== 'TOKEN_REQUIRED') {
        return null;
      }
      const minted = await mintVoterTokenFromServer();
      if (!minted) return null;
      res = await sendPost(minted);
    }

    if (!res.ok) return null;
    const data = (await res.json()) as Partial<CommunityActionResponse>;
    if (!data || typeof data.enabled !== 'boolean') return null;
    return {
      enabled: data.enabled,
      arxivId: typeof data.arxivId === 'string' ? data.arxivId : canonicalId,
      upvotes: Number(data.upvotes ?? 0),
      saves: Number(data.saves ?? 0),
    };
  } catch {
    return null;
  }
}
