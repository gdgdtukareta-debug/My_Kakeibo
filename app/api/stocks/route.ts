import { MarketQuote } from '@/app/types';
import { DEFAULT_USDJPY_FALLBACK, normalizeSymbolInput } from '@/lib/financeUtils';
import { requireApiAuth } from '@/lib/serverAuth';

const USDJPY_TICKER = 'USDJPY=X';
const CACHE_TTL_MS = 10 * 60 * 1000;
const TICKER_REGEX = /^[A-Z0-9.\-=]{1,20}$/;
const MAX_QUOTE_CACHE_ENTRIES = 500;
const MAX_TRACKED_USERS = 1000;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_REQ_PER_WINDOW = 60;
const FORCE_REFRESH_COOLDOWN_MS = 60 * 1000;

const quoteCache = new Map<string, { data: MarketQuote; expiresAt: number }>();
const userUsageMap = new Map<string, { windowStart: number; count: number; lastForceRefreshAt: number }>();
let fxCache: { rate: number; expiresAt: number } | null = null;
let lastKnownUsdJpy: number | null = null;

function setQuoteCache(ticker: string, data: MarketQuote, now: number) {
    if (quoteCache.size >= MAX_QUOTE_CACHE_ENTRIES) {
        for (const [k, v] of quoteCache.entries()) {
            if (now >= v.expiresAt) {
                quoteCache.delete(k);
            }
        }
        while (quoteCache.size >= MAX_QUOTE_CACHE_ENTRIES) {
            const oldestKey = quoteCache.keys().next().value;
            if (!oldestKey) break;
            quoteCache.delete(oldestKey);
        }
    }
    quoteCache.delete(ticker);
    quoteCache.set(ticker, { data, expiresAt: now + CACHE_TTL_MS });
}

function checkUserRateLimit(
    uid: string,
    requestedForceRefresh: boolean,
    now: number
): { allowed: boolean; effectiveForceRefresh: boolean } {
    if (userUsageMap.size >= MAX_TRACKED_USERS) {
        for (const [k, v] of userUsageMap.entries()) {
            if (now - v.windowStart >= RATE_WINDOW_MS && now - v.lastForceRefreshAt >= FORCE_REFRESH_COOLDOWN_MS) {
                userUsageMap.delete(k);
            }
        }
        while (userUsageMap.size >= MAX_TRACKED_USERS) {
            const oldestKey = userUsageMap.keys().next().value;
            if (!oldestKey) break;
            userUsageMap.delete(oldestKey);
        }
    }

    let entry = userUsageMap.get(uid);
    if (!entry) {
        entry = { windowStart: now, count: 0, lastForceRefreshAt: 0 };
        userUsageMap.set(uid, entry);
    }

    if (now - entry.windowStart >= RATE_WINDOW_MS) {
        entry.windowStart = now;
        entry.count = 0;
    }

    if (entry.count >= MAX_REQ_PER_WINDOW) {
        return { allowed: false, effectiveForceRefresh: false };
    }
    entry.count += 1;

    let effectiveForceRefresh = false;
    if (requestedForceRefresh && now - entry.lastForceRefreshAt >= FORCE_REFRESH_COOLDOWN_MS) {
        entry.lastForceRefreshAt = now;
        effectiveForceRefresh = true;
    }

    return { allowed: true, effectiveForceRefresh };
}

function getFallbackQuote(fallbackPrice = 0): MarketQuote {
    const safePrice = Number.isFinite(fallbackPrice) && fallbackPrice > 0 ? fallbackPrice : 0;
    return {
        currentPrice: safePrice,
        week52High: safePrice,
        week52Low: safePrice,
        priceChange: 0,
        priceChangePercent: 0,
        isError: true,
    };
}

function parseValidFxRate(val: unknown): number | null {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 50 || n >= 500) return null;
    return Math.round(n * 100) / 100;
}

function parseYahooChartJson(json: unknown, fallbackPrice = 0): MarketQuote {
    try {
        const obj = json as {
            chart?: {
                result?: Array<{
                    meta?: Record<string, unknown>;
                    timestamp?: number[];
                    indicators?: {
                        quote?: Array<{
                            close?: Array<number | null>;
                            high?: Array<number | null>;
                            low?: Array<number | null>;
                        }>;
                    };
                }>;
            };
        };

        const result = obj?.chart?.result?.[0];
        if (!result) return getFallbackQuote(fallbackPrice);

        const meta = result.meta || {};
        const timestamps = result.timestamp || [];
        const quotes = result.indicators?.quote?.[0] || {};
        const closes = quotes.close || [];
        const highs = quotes.high || [];
        const lows = quotes.low || [];

        const metaPriceNum = Number(meta.regularMarketPrice);
        let currentPrice = Number.isFinite(metaPriceNum) && metaPriceNum > 0 ? metaPriceNum : 0;
        const validCloses: number[] = [];
        const validHighs1y: number[] = [];
        const validLows1y: number[] = [];

        for (let i = 0; i < timestamps.length; i++) {
            const c = closes[i];
            const h = highs[i];
            const l = lows[i];

            const closeCandidate = Number(c);
            const highCandidate = Number(h);
            const lowCandidate = Number(l);

            const hasValidClose = c !== null && c !== undefined && Number.isFinite(closeCandidate) && closeCandidate > 0;
            const hasValidHigh = h !== null && h !== undefined && Number.isFinite(highCandidate) && highCandidate > 0;
            const hasValidLow = l !== null && l !== undefined && Number.isFinite(lowCandidate) && lowCandidate > 0;

            if (hasValidClose) {
                validCloses.push(closeCandidate);
                currentPrice = closeCandidate;
            }

            if (hasValidHigh) {
                validHighs1y.push(highCandidate);
            } else if (hasValidClose) {
                validHighs1y.push(closeCandidate);
            }

            if (hasValidLow) {
                validLows1y.push(lowCandidate);
            } else if (hasValidClose) {
                validLows1y.push(closeCandidate);
            }
        }

        if (!(currentPrice > 0)) {
            return getFallbackQuote(fallbackPrice);
        }

        const meta52High = Number(meta.fiftyTwoWeekHigh);
        const meta52Low = Number(meta.fiftyTwoWeekLow);

        const week52HighCandidates = [...validHighs1y, currentPrice];
        if (Number.isFinite(meta52High) && meta52High > 0) week52HighCandidates.push(meta52High);
        const week52High = Math.max(...week52HighCandidates);

        const week52LowCandidates = [...validLows1y, currentPrice];
        if (Number.isFinite(meta52Low) && meta52Low > 0) week52LowCandidates.push(meta52Low);
        const week52Low = Math.min(...week52LowCandidates);

        const prevClose =
            validCloses.length >= 2
                ? validCloses[validCloses.length - 2]
                : Number(meta.chartPreviousClose) || Number(meta.previousClose) || currentPrice;
        const diff = prevClose > 0 ? currentPrice - prevClose : 0;
        const priceChange = Math.round(diff * 100) / 100 || 0;
        const priceChangePercent = prevClose > 0 ? Math.round((diff / prevClose) * 100 * 100) / 100 || 0 : 0;

        return {
            currentPrice: Math.round(currentPrice * 100) / 100,
            week52High: Math.round(week52High * 100) / 100,
            week52Low: Math.round(week52Low * 100) / 100,
            priceChange,
            priceChangePercent,
            metaName: String(meta.longName || meta.shortName || meta.symbol || '').trim(),
            isError: false,
        };
    } catch {
        return getFallbackQuote(fallbackPrice);
    }
}

async function fetchYahooChart(ticker: string, range: '1y' | '5d'): Promise<{ status: number; quote: MarketQuote }> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d`;
    try {
        const res = await fetch(url, {
            method: 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
            signal: AbortSignal.timeout(8000),
            cache: 'no-store',
        });
        if (!res.ok) {
            return { status: res.status, quote: getFallbackQuote(0) };
        }
        const json = await res.json();
        return { status: res.status, quote: parseYahooChartJson(json, 0) };
    } catch {
        return { status: 0, quote: getFallbackQuote(0) };
    }
}

async function resolveFxRate(forceRefresh: boolean, clientFallbackFx?: number): Promise<{ usdJpy: number; isFxFallback: boolean }> {
    const now = Date.now();
    if (!forceRefresh && fxCache && now < fxCache.expiresAt) {
        return { usdJpy: fxCache.rate, isFxFallback: false };
    }

    const { quote } = await fetchYahooChart(USDJPY_TICKER, '5d');
    const liveRate = !quote.isError ? parseValidFxRate(quote.currentPrice) : null;
    if (liveRate !== null) {
        fxCache = { rate: liveRate, expiresAt: now + CACHE_TTL_MS };
        lastKnownUsdJpy = liveRate;
        return { usdJpy: liveRate, isFxFallback: false };
    }

    const fallback = lastKnownUsdJpy ?? parseValidFxRate(clientFallbackFx) ?? DEFAULT_USDJPY_FALLBACK;
    return { usdJpy: fallback, isFxFallback: true };
}

function getJstTimeStr(): string {
    try {
        return new Intl.DateTimeFormat('ja-JP', {
            timeZone: 'Asia/Tokyo',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(new Date());
    } catch {
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
}

export async function POST(req: Request) {
    try {
        const authCheck = await requireApiAuth(req);
        if (!authCheck.ok) {
            return Response.json({ ok: false, error: authCheck.error }, { status: authCheck.status });
        }

        const body = await req.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return Response.json({ ok: false, error: 'リクエスト形式が不正です' }, { status: 400 });
        }

        const nowMs = Date.now();
        const rateCheck = checkUserRateLimit(authCheck.user.uid, Boolean(body.forceRefresh), nowMs);
        if (!rateCheck.allowed) {
            return Response.json(
                { ok: false, error: '株価の取得回数が上限を超えました。1分ほど待ってから再度お試しください。' },
                { status: 429 }
            );
        }

        const action = body.action === 'lookup' ? 'lookup' : 'batch';
        const forceRefresh = rateCheck.effectiveForceRefresh;
        const clientFallbackFx = typeof body.fallbackUsdJpy === 'number' ? body.fallbackUsdJpy : undefined;

        if (action === 'lookup') {
            const rawCode = typeof body.code === 'string' ? body.code : '';
            const hint = typeof body.hint === 'string' ? body.hint : undefined;
            const norm = normalizeSymbolInput(rawCode, hint);

            if (!norm.isValid || !norm.cleanSymbol || !TICKER_REGEX.test(norm.ticker)) {
                return Response.json({
                    ok: true,
                    found: false,
                    symbol: '',
                    ticker: '',
                    market: 'UNKNOWN',
                    isUS: false,
                    stockType: '国内株式',
                    priceUnit: '円',
                    name: '',
                    currentPrice: 0,
                    week52High: 0,
                    week52Low: 0,
                    priceChange: 0,
                    priceChangePercent: 0,
                    error: '国内証券コード（例: 8306 / 130A）または米国株ティッカー（例: AAPL / VYM / BRK.B）を入力してください。',
                });
            }

            const now = Date.now();
            const cached = !forceRefresh ? quoteCache.get(norm.ticker) : undefined;
            let quote: MarketQuote;
            let status = 200;

            if (cached && now < cached.expiresAt) {
                quote = cached.data;
            } else {
                const res = await fetchYahooChart(norm.ticker, '1y');
                status = res.status;
                quote = res.quote;
                if (!quote.isError && quote.currentPrice > 0) {
                    setQuoteCache(norm.ticker, quote, now);
                }
            }

            if (quote.isError || !(quote.currentPrice > 0)) {
                const errorMsg =
                    status === 404
                        ? `銘柄（${norm.ticker}）が見つかりませんでした。コード／ティッカーを確認してください。見つからない場合でも、銘柄名を手入力してそのまま登録できます。`
                        : `銘柄（${norm.ticker}）の株価情報を取得できませんでした。コード／ティッカーを確認するか、銘柄名を手入力して登録してください。`;
                return Response.json({
                    ok: true,
                    found: false,
                    symbol: norm.cleanSymbol,
                    ticker: norm.ticker,
                    market: norm.market,
                    isUS: norm.isUS,
                    stockType: norm.stockType,
                    priceUnit: norm.priceUnit,
                    name: '',
                    currentPrice: 0,
                    week52High: 0,
                    week52Low: 0,
                    priceChange: 0,
                    priceChangePercent: 0,
                    error: errorMsg,
                });
            }

            const fx = norm.isUS ? await resolveFxRate(false, clientFallbackFx) : null;

            return Response.json({
                ok: true,
                found: true,
                symbol: norm.cleanSymbol,
                ticker: norm.ticker,
                market: norm.market,
                isUS: norm.isUS,
                stockType: norm.stockType,
                priceUnit: norm.priceUnit,
                name: quote.metaName || norm.cleanSymbol,
                currentPrice: quote.currentPrice,
                week52High: quote.week52High,
                week52Low: quote.week52Low,
                priceChange: quote.priceChange,
                priceChangePercent: quote.priceChangePercent,
                usdJpy: fx?.usdJpy,
                isFxFallback: fx?.isFxFallback,
                error: '',
            });
        }

        // action === 'batch'
        const rawTickers: unknown[] = Array.isArray(body.tickers) ? body.tickers : [];
        const uniqueTickers: string[] = [];
        const seen = new Set<string>();

        for (const t of rawTickers) {
            if (typeof t !== 'string') continue;
            const norm = normalizeSymbolInput(t);
            if (!norm.isValid || !norm.ticker || !TICKER_REGEX.test(norm.ticker)) continue;
            if (seen.has(norm.ticker)) continue;
            seen.add(norm.ticker);
            uniqueTickers.push(norm.ticker);
            if (uniqueTickers.length >= 60) break;
        }

        const now = Date.now();
        const quotes: Record<string, MarketQuote> = {};
        const toFetch: string[] = [];

        for (const ticker of uniqueTickers) {
            const cached = !forceRefresh ? quoteCache.get(ticker) : undefined;
            if (cached && now < cached.expiresAt) {
                quotes[ticker] = cached.data;
            } else {
                toFetch.push(ticker);
            }
        }

        const fxPromise = resolveFxRate(forceRefresh, clientFallbackFx);

        // 並列度8件ずつのチャンクで取得
        const CHUNK_SIZE = 8;
        for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
            const chunk = toFetch.slice(i, i + CHUNK_SIZE);
            const results = await Promise.allSettled(chunk.map((ticker) => fetchYahooChart(ticker, '1y')));
            for (let j = 0; j < chunk.length; j++) {
                const ticker = chunk[j];
                const r = results[j];
                if (r.status === 'fulfilled') {
                    const q = r.value.quote;
                    quotes[ticker] = q;
                    if (!q.isError && q.currentPrice > 0) {
                        setQuoteCache(ticker, q, Date.now());
                    }
                } else {
                    quotes[ticker] = getFallbackQuote(0);
                }
            }
        }

        const fx = await fxPromise;

        return Response.json({
            ok: true,
            quotes,
            usdJpy: fx.usdJpy,
            isFxFallback: fx.isFxFallback,
            updatedAt: getJstTimeStr(),
        });
    } catch {
        return Response.json({ ok: false, error: '株価情報の取得中にエラーが発生しました' }, { status: 500 });
    }
}
