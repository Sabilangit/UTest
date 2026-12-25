export type OpenTextSource =
  | 'task_feedback'
  | 'survey_open'
  | 'researcher_note'
  | 'participant_pin'
  | 'replay_note';
export type KeywordSentimentCue = 'friction' | 'positive' | 'neutral';

export interface OpenTextQuoteInput {
  id: string;
  source: OpenTextSource;
  sourceLabel: string;
  sessionId: string;
  participantCode: string;
  missionId?: string;
  taskOrderIndex?: number;
  timestampMs?: number;
  status?: string;
  seqScore?: number | null;
  text: string;
}

export interface OpenTextQuoteItem extends OpenTextQuoteInput {
  tokens: string[];
  sentiment: KeywordSentimentCue;
}

export interface KeywordThemeItem {
  term: string;
  count: number;
  sessionCount: number;
  sentiment: KeywordSentimentCue;
  quoteIds: string[];
}

export interface OpenTextInsights {
  totalQuotes: number;
  frictionQuoteCount: number;
  positiveQuoteCount: number;
  keywords: KeywordThemeItem[];
  quotes: OpenTextQuoteItem[];
}

// Indonesian + English common filler stopwords (deliberately excludes UX polarity words like sulit/bingung/jelas/mudah/tidak)
const STOPWORDS = new Set([
  // Indonesian
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'pada', 'adalah', 'sebagai',
  'juga', 'atau', 'karena', 'oleh', 'saat', 'agar', 'tetapi', 'namun', 'jika', 'bila', 'kalau',
  'sudah', 'telah', 'belum', 'akan', 'sedang', 'bisa', 'dapat', 'harus', 'perlu', 'ingin', 'mau',
  'saya', 'aku', 'kami', 'kita', 'anda', 'kamu', 'mereka', 'nya', 'ada', 'jadi', 'hanya', 'cuma',
  'saja', 'lebih', 'sangat', 'sekali', 'banget', 'agak', 'cukup', 'masih', 'lagi', 'paling', 'semua',
  'setiap', 'beberapa', 'banyak', 'sedikit', 'seperti', 'kayak', 'buat', 'bikin', 'sama', 'dengan',
  'dalam', 'luar', 'atas', 'bawah', 'tapi', 'kalau', 'pas', 'waktu', 'ketika', 'setelah', 'sebelum',
  'supaya', 'biar', 'mungkin', 'langsung', 'terus', 'lalu', 'kemudian', 'pertama', 'kedua', 'ketiga',
  'disini', 'disana', 'situ', 'sini', 'tadi', 'barusan', 'udah', 'gak', 'nggak', 'enggak', 'aja',
  'sih', 'kok', 'deh', 'dong', 'nih', 'tuh', 'pun', 'yaa', 'iya', 'oke', 'okay', 'aman',
  // English
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'onto', 'about', 'there', 'their',
  'they', 'them', 'then', 'than', 'when', 'where', 'what', 'which', 'who', 'how', 'why', 'was',
  'were', 'are', 'have', 'has', 'had', 'been', 'being', 'will', 'would', 'could', 'should', 'can',
  'may', 'might', 'must', 'just', 'very', 'really', 'quite', 'some', 'any', 'all', 'most', 'more',
  'also', 'only', 'even', 'still', 'back', 'here', 'your', 'you', 'our', 'but', 'its', 'too',
]);

// Words allowed inside meaningful 2-word UX phrases even if short/negation
const PHRASE_NEGATORS = new Set(['tidak', 'kurang', 'belum', 'susah', 'sulit', 'bukan', 'no', 'not', 'hard', 'cant']);

const FRICTION_WORDS = new Set([
  'bingung', 'membingungkan', 'sulit', 'susah', 'ribet', 'rumit', 'lama', 'lambat', 'lemot', 'lag',
  'error', 'eror', 'bug', 'gagal', 'macet', 'stuck', 'buntu', 'nyasar', 'salah', 'keliru', 'hilang',
  'tersembunyi', 'kecil', 'kurang', 'aneh', 'berat', 'repot', 'pusing', 'capek', 'lelah', 'rusak',
  'ketutup', 'tertutup', 'tumpang', 'tindih', 'berantakan', 'kacau', 'buruk', 'jelek', 'parah',
  'confusing', 'confused', 'hard', 'difficult', 'slow', 'broken', 'stuck', 'unclear', 'hidden',
  'small', 'missing', 'wrong', 'fail', 'failed', 'frustrating', 'annoying', 'cluttered', 'bad',
]);

const POSITIVE_WORDS = new Set([
  'mudah', 'gampang', 'jelas', 'cepat', 'lancar', 'bagus', 'keren', 'rapi', 'bersih', 'nyaman',
  'intuitif', 'simpel', 'simple', 'sederhana', 'membantu', 'enak', 'mantap', 'mulus', 'langsung',
  'paham', 'dipahami', 'terbaca', 'responsif', 'senang', 'puas', 'suka', 'baik',
  'easy', 'clear', 'fast', 'smooth', 'clean', 'intuitive', 'helpful', 'good', 'great', 'nice',
  'simple', 'responsive', 'pleasant', 'love', 'awesome',
]);

function normalizeWords(rawText: string): string[] {
  return rawText
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w));
}

function classifyTermSentiment(term: string): KeywordSentimentCue {
  const parts = term.split(' ');
  const hasNegator = parts.some((p) => PHRASE_NEGATORS.has(p));
  if (hasNegator) {
    if (parts.some((p) => POSITIVE_WORDS.has(p))) return 'friction'; // e.g., "tidak jelas", "kurang mudah"
    return 'friction';
  }
  if (parts.some((p) => FRICTION_WORDS.has(p))) return 'friction';
  if (parts.some((p) => POSITIVE_WORDS.has(p))) return 'positive';
  return 'neutral';
}

function classifyQuoteSentiment(tokens: string[]): KeywordSentimentCue {
  let frictionHits = 0;
  let positiveHits = 0;
  for (const t of tokens) {
    const cue = classifyTermSentiment(t);
    if (cue === 'friction') frictionHits += 1;
    else if (cue === 'positive') positiveHits += 1;
  }
  if (frictionHits > 0 && frictionHits >= positiveHits) return 'friction';
  if (positiveHits > 0) return 'positive';
  return 'neutral';
}

/**
 * Deterministic, rule-based (Zero-AI) Open-Text Keyword & Quote Explorer.
 * Extracts meaningful unigrams and negated/UX bigrams from Indonesian & English participant responses.
 */
export function buildOpenTextInsights(
  inputs: OpenTextQuoteInput[],
  options?: { maxKeywords?: number },
): OpenTextInsights {
  const maxKeywords = options?.maxKeywords ?? 24;
  const termMap = new Map<
    string,
    {
      count: number;
      sessions: Set<string>;
      quoteIds: Set<string>;
      sentiment: KeywordSentimentCue;
    }
  >();

  const quotes: OpenTextQuoteItem[] = [];

  for (const item of inputs) {
    const cleanText = item.text.trim();
    if (!cleanText || cleanText === '-' || cleanText.length < 2) continue;

    const rawWords = normalizeWords(cleanText);
    const quoteTerms = new Set<string>();

    // 1. Extract negated/meaningful bigrams first (e.g., "tidak jelas", "kurang besar", "susah dicari")
    const consumedIndices = new Set<number>();
    for (let i = 0; i < rawWords.length - 1; i += 1) {
      const a = rawWords[i];
      const b = rawWords[i + 1];
      if (PHRASE_NEGATORS.has(a) && b.length >= 3 && !STOPWORDS.has(b)) {
        quoteTerms.add(`${a} ${b}`);
        consumedIndices.add(i);
        consumedIndices.add(i + 1);
      }
    }

    // 2. Extract informative unigrams
    for (let i = 0; i < rawWords.length; i += 1) {
      if (consumedIndices.has(i)) continue;
      const w = rawWords[i];
      if (w.length < 3) continue;
      if (STOPWORDS.has(w) || PHRASE_NEGATORS.has(w)) continue;
      quoteTerms.add(w);
    }

    const tokenList = Array.from(quoteTerms);
    const sentiment = classifyQuoteSentiment(tokenList);

    quotes.push({
      ...item,
      text: cleanText,
      tokens: tokenList,
      sentiment,
    });

    for (const term of tokenList) {
      const existing = termMap.get(term) ?? {
        count: 0,
        sessions: new Set<string>(),
        quoteIds: new Set<string>(),
        sentiment: classifyTermSentiment(term),
      };
      existing.count += 1;
      existing.sessions.add(item.sessionId);
      existing.quoteIds.add(item.id);
      termMap.set(term, existing);
    }
  }

  const keywords: KeywordThemeItem[] = Array.from(termMap.entries())
    .map(([term, data]) => ({
      term,
      count: data.count,
      sessionCount: data.sessions.size,
      sentiment: data.sentiment,
      quoteIds: Array.from(data.quoteIds),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.sessionCount !== a.sessionCount) return b.sessionCount - a.sessionCount;
      // Prioritize UX friction words on ties so usability problems surface first
      const rank = (s: KeywordSentimentCue) => (s === 'friction' ? 2 : s === 'positive' ? 1 : 0);
      if (rank(b.sentiment) !== rank(a.sentiment)) return rank(b.sentiment) - rank(a.sentiment);
      return a.term.localeCompare(b.term);
    })
    .slice(0, maxKeywords);

  return {
    totalQuotes: quotes.length,
    frictionQuoteCount: quotes.filter((q) => q.sentiment === 'friction').length,
    positiveQuoteCount: quotes.filter((q) => q.sentiment === 'positive').length,
    keywords,
    quotes,
  };
}
