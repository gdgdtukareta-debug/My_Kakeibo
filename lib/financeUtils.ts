import type {
    EnrichedStock,
    LineStatus,
    MarketFilter,
    MarketQuote,
    NisaSettings,
    StockItem,
    StrategyFloor,
    ZoneEvaluation,
} from '../app/types';

export const DEFAULT_USDJPY_FALLBACK = 150.0;
export const MAX_MONEY_JPY = 1_000_000_000;
export const MAX_STOCK_SHARES = 100_000_000;
export const MAX_STOCK_PRICE = 1_000_000_000;
export const MIN_GAS_PASSPHRASE_LEN = 12;
export const MAX_GAS_PASSPHRASE_LEN = 128;

export function isValidGasWebAppUrl(rawUrl: string): boolean {
    try {
        const u = new URL(rawUrl.trim());
        return (
            u.protocol === 'https:' &&
            u.hostname === 'script.google.com' &&
            u.username === '' &&
            u.password === '' &&
            /^\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/.test(u.pathname)
        );
    } catch {
        return false;
    }
}

export function isAllowedGasRedirectUrl(rawUrl: string, baseUrl?: string): boolean {
    try {
        const u = baseUrl ? new URL(rawUrl.trim(), baseUrl) : new URL(rawUrl.trim());
        return (
            u.protocol === 'https:' &&
            u.username === '' &&
            u.password === '' &&
            (u.hostname === 'script.googleusercontent.com' || u.hostname === 'script.google.com')
        );
    } catch {
        return false;
    }
}

export function escapeCsvCell(value: string | number | undefined): string {
    const str = String(value ?? '');
    const safeStr = /^\s*[=+\-@\t\r\n]/.test(str) ? `'${str}` : str;
    return `"${safeStr.replace(/"/g, '""')}"`;
}

export function formatCsvDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ja-JP');
}

export function splitMemoUrls(text: string): Array<{ type: 'text' | 'url'; value: string }> {
    if (!text) return [];
    const re = /https:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;
    const parts: Array<{ type: 'text' | 'url'; value: string }> = [];
    const pushText = (val: string) => {
        if (!val) return;
        const prev = parts[parts.length - 1];
        if (prev && prev.type === 'text') {
            prev.value += val;
        } else {
            parts.push({ type: 'text', value: val });
        }
    };
    let lastIndex = 0;

    for (const match of text.matchAll(re)) {
        const start = match.index ?? 0;
        const raw = match[0];
        if (start > lastIndex) {
            pushText(text.slice(lastIndex, start));
        }

        let candidate = raw;
        while (candidate.length > 'https://'.length) {
            const last = candidate[candidate.length - 1];
            if (/[.,;:!?]/.test(last)) {
                candidate = candidate.slice(0, -1);
                continue;
            }
            if (last === ')') {
                const opens = (candidate.match(/\(/g) || []).length;
                const closes = (candidate.match(/\)/g) || []).length;
                if (closes > opens) {
                    candidate = candidate.slice(0, -1);
                    continue;
                }
            }
            if (last === ']') {
                const opens = (candidate.match(/\[/g) || []).length;
                const closes = (candidate.match(/\]/g) || []).length;
                if (closes > opens) {
                    candidate = candidate.slice(0, -1);
                    continue;
                }
            }
            break;
        }

        let isValid = false;
        try {
            const u = new URL(candidate);
            isValid = u.protocol === 'https:' && Boolean(u.hostname);
        } catch {
            isValid = false;
        }

        if (isValid) {
            parts.push({ type: 'url', value: candidate });
            pushText(raw.slice(candidate.length));
        } else {
            pushText(raw);
        }

        lastIndex = start + raw.length;
    }

    if (lastIndex < text.length) {
        pushText(text.slice(lastIndex));
    }

    return parts;
}

export const STRATEGY_FLOOR_ORDER: StrategyFloor[] = ['1F', '2F', '3F'];

export const STRATEGY_FLOOR_TARGETS: Record<StrategyFloor, number> = {
    '1F': 40,
    '2F': 30,
    '3F': 30,
};

export const STRATEGY_FLOORS: Record<
    StrategyFloor,
    {
        key: StrategyFloor;
        floorNum: string;
        shortName: string;
        fullName: string;
        subtitle: string;
        icon: string;
        colorTop: string;
        colorBottom: string;
    }
> = {
    '1F': {
        key: '1F',
        floorNum: '1階',
        shortName: '永久保有',
        fullName: '1階：永久保有株',
        subtitle: '目標40%・配当3.0〜3.5%+・永久保有',
        icon: '🏛️',
        colorTop: '#fbbf24',
        colorBottom: '#d97706',
    },
    '2F': {
        key: '2F',
        floorNum: '2階',
        shortName: '成長回収',
        fullName: '2階：配当＋成長回収株',
        subtitle: '目標30%・配当3.8〜4.0%+・+20%出口',
        icon: '🚀',
        colorTop: '#22d3ee',
        colorBottom: '#0284c7',
    },
    '3F': {
        key: '3F',
        floorNum: '3階',
        shortName: '株主優待',
        fullName: '3階：株主優待＋配当株',
        subtitle: '目標30%・総合3.5%+・長期保有',
        icon: '🎁',
        colorTop: '#f472b6',
        colorBottom: '#c026d3',
    },
};

export const SECTOR_OPTIONS: string[] = [
    '水産・農林業',
    '鉱業',
    '建設業',
    '食料品',
    '繊維製品',
    'パルプ・紙',
    '化学',
    '医薬品',
    '石油・石炭製品',
    'ゴム製品',
    'ガラス・土石製品',
    '鉄鋼',
    '非鉄金属',
    '金属製品',
    '機械',
    '電気機器',
    '輸送用機器',
    '精密機器',
    'その他製品',
    '電気・ガス業',
    '陸運業',
    '海運業',
    '空運業',
    '倉庫・運輸関連業',
    '情報・通信業',
    '卸売業',
    '小売業',
    '銀行業',
    '証券・商品先物取引業',
    '保険業',
    'その他金融業',
    '不動産業',
    'サービス業',
    '米国高配当ETF',
    '米国IT・ハイテク',
    '米国生活必需品',
    '米国金融',
    '米国ヘルスケア',
];

export function roundNum(v: number, digits = 0): number {
    const m = Math.pow(10, digits);
    return Math.round(v * m) / m;
}

export function cleanNumericString(val: unknown): string {
    if (val === '' || val === null || val === undefined) return '';
    const map: Record<string, string> = {
        '．': '.',
        '，': ',',
        '－': '-',
        'ー': '-',
        '＄': '$',
    };
    return String(val)
        .replace(/[０-９．，－ー＄]/g, (ch) => map[ch] || String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/[,¥￥$円ドルUSDusd\s]/g, '')
        .trim();
}

export function parseOptionalNumber(val: unknown): number | null {
    if (val === '' || val === null || val === undefined) return null;
    if (typeof val === 'number') {
        return Number.isFinite(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER ? val : null;
    }
    const cleaned = cleanNumericString(val);
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : null;
}

export function parseOptionalPrice(val: unknown): number | null {
    const n = parseOptionalNumber(val);
    if (n === null || n <= 0 || n > MAX_STOCK_PRICE) return null;
    return Math.round(n * 100) / 100;
}

export function normalizeZoneRange(lowVal: unknown, highVal: unknown): { low: number | null; high: number | null } {
    const low = parseOptionalPrice(lowVal);
    const high = parseOptionalPrice(highVal);
    if (low !== null && high !== null && low > high) {
        return { low: high, high: low };
    }
    return { low, high };
}

export function getTodayJstStr(): string {
    try {
        return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
    } catch {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
}

export function isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function normalizePurchaseDate(val: unknown): string {
    if (val === '' || val === null || val === undefined) return '';
    const str = String(val)
        .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/[／．]/g, '/')
        .replace(/[－ー]/g, '-')
        .trim();
    if (!str) return '';
    const m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (!m) return '';
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return '';
    const dt = new Date(year, month - 1, day);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return '';
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function calcHoldingPeriod(
    purchaseDateStr: string,
    refDateStr?: string
): { valid: boolean; isOver3Years: boolean; years: number; months: number; label: string } {
    const norm = normalizePurchaseDate(purchaseDateStr);
    if (!norm) return { valid: false, isOver3Years: false, years: 0, months: 0, label: '' };
    const todayStr = refDateStr || getTodayJstStr();
    const p = norm.split('-').map(Number);
    const t = todayStr.split('-').map(Number);

    const y3 = p[0] + 3;
    const d3 = p[1] === 2 && p[2] === 29 && !isLeapYear(y3) ? 28 : p[2];
    const threshold3Str = `${String(y3).padStart(4, '0')}-${String(p[1]).padStart(2, '0')}-${String(d3).padStart(2, '0')}`;
    const isOver3Years = todayStr >= threshold3Str;

    let totalMonths = (t[0] - p[0]) * 12 + (t[1] - p[1]);
    const effectivePDay = p[1] === 2 && p[2] === 29 && t[1] === 2 && !isLeapYear(t[0]) ? 28 : p[2];
    if (t[2] < effectivePDay) totalMonths -= 1;
    if (totalMonths < 0) totalMonths = 0;
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    const label = years > 0 ? `${years}年${months}ヶ月` : `${months}ヶ月`;
    return { valid: true, isOver3Years, years, months, label };
}

export type SymbolNormalizeResult = {
    isValid: boolean;
    market: 'JP' | 'US' | 'UNKNOWN';
    isUS: boolean;
    isDomesticValid: boolean;
    stockType: string;
    priceUnit: 'USD' | '円';
    cleanSymbol: string;
    ticker: string;
};

export function normalizeSymbolInput(rawCode: unknown, hint?: string): SymbolNormalizeResult {
    const cleaned = String(rawCode || '')
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/．/g, '.')
        .replace(/[－ー]/g, '-')
        .replace(/＄/g, '$')
        .trim()
        .replace(/^\$+/, '')
        .trim()
        .toUpperCase();

    if (!cleaned) {
        return {
            isValid: false,
            market: 'UNKNOWN',
            isUS: false,
            isDomesticValid: false,
            stockType: '国内株式',
            priceUnit: '円',
            cleanSymbol: '',
            ticker: '',
        };
    }

    const jpCandidate = cleaned.replace(/\.T$/i, '');
    if (/^(?=.*\d)[0-9A-Z]{4}$/.test(jpCandidate)) {
        return {
            isValid: true,
            market: 'JP',
            isUS: false,
            isDomesticValid: true,
            stockType: '国内株式',
            priceUnit: '円',
            cleanSymbol: jpCandidate,
            ticker: `${jpCandidate}.T`,
        };
    }

    if (/^[A-Z]{1,5}([.\-][A-Z]{1,2})?$/.test(cleaned)) {
        return {
            isValid: true,
            market: 'US',
            isUS: true,
            isDomesticValid: false,
            stockType: '米国株式',
            priceUnit: 'USD',
            cleanSymbol: cleaned,
            ticker: cleaned.replace(/\./g, '-'),
        };
    }

    const hintStr = String(hint || '').trim();
    const hintUS = hintStr === 'US' || hintStr.includes('米国') || hintStr.toUpperCase().includes('USD');
    return {
        isValid: false,
        market: hintUS ? 'US' : 'UNKNOWN',
        isUS: hintUS,
        isDomesticValid: false,
        stockType: hintUS ? '米国株式' : '国内株式',
        priceUnit: hintUS ? 'USD' : '円',
        cleanSymbol: cleaned,
        ticker: '',
    };
}

export function canonicalSymbolKey(rawSym: unknown): string {
    const raw = String(rawSym !== undefined && rawSym !== null ? rawSym : '').trim();
    if (!raw) return '';
    const norm = normalizeSymbolInput(raw);
    const base = norm.cleanSymbol || raw.replace(/\.T$/i, '').toUpperCase();
    return base.replace(/\./g, '-');
}

export function parseStrategyFloors(raw: unknown): StrategyFloor[] {
    if (!raw) return [];
    const text = Array.isArray(raw) ? raw.join(',') : String(raw);
    const norm = text
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .toUpperCase();
    const tokens = norm.split(/[,、，・\/／\s\n]+/).filter(Boolean);
    const set = new Set<StrategyFloor>();
    for (const t of tokens) {
        if (t === '1' || /(?:^|[^\d])1(?:階|F)/.test(t) || t.includes('永久') || t.includes('小槌')) set.add('1F');
        if (t === '2' || /(?:^|[^\d])2(?:階|F)/.test(t) || t.includes('成長') || t.includes('回収') || t.includes('増築')) set.add('2F');
        if (t === '3' || /(?:^|[^\d])3(?:階|F)/.test(t) || t.includes('優待') || t.includes('ゴール')) set.add('3F');
    }
    return STRATEGY_FLOOR_ORDER.filter((f) => set.has(f));
}

export function formatStrategyFloorsShort(floors: StrategyFloor[]): string {
    return parseStrategyFloors(floors)
        .map((f) => STRATEGY_FLOORS[f].floorNum)
        .join('・');
}

export function mergeStrategyFloors(floorsA: unknown, floorsB: unknown): StrategyFloor[] {
    return parseStrategyFloors([...parseStrategyFloors(floorsA), ...parseStrategyFloors(floorsB)]);
}

export function evaluateZone(
    currentPrice: number,
    low: number | null,
    high: number | null,
    dividend: number,
    isPriceUnavailable: boolean
): ZoneEvaluation {
    if (low === null && high === null) {
        return {
            low: null,
            high: null,
            effLow: null,
            effHigh: null,
            status: 'no_zone',
            distancePct: null,
            yieldAtHigh: null,
            yieldAtLow: null,
        };
    }
    const effHigh = high !== null ? high : (low as number);
    const effLow = low !== null ? low : (high as number);
    const yieldAtHigh = dividend > 0 && effHigh > 0 ? Number(((dividend / effHigh) * 100).toFixed(2)) : null;
    const yieldAtLow = dividend > 0 && effLow > 0 ? Number(((dividend / effLow) * 100).toFixed(2)) : null;

    if (isPriceUnavailable || !(currentPrice > 0)) {
        return {
            low,
            high,
            effLow,
            effHigh,
            status: 'unknown',
            distancePct: null,
            yieldAtHigh,
            yieldAtLow,
        };
    }

    let status: ZoneEvaluation['status'] = 'far';
    let distancePct = 0;
    if (low !== null && currentPrice < low) {
        status = 'below';
        distancePct = 0;
    } else if (currentPrice <= effHigh) {
        status = 'in';
        distancePct = 0;
    } else {
        distancePct = Number((((currentPrice - effHigh) / currentPrice) * 100).toFixed(2));
        status = distancePct <= 5.0 ? 'near' : 'far';
    }

    return {
        low,
        high,
        effLow,
        effHigh,
        status,
        distancePct,
        yieldAtHigh,
        yieldAtLow,
    };
}

export function deriveLineStatus(pz: ZoneEvaluation, cz: ZoneEvaluation): LineStatus {
    if (cz.status === 'in' || cz.status === 'below') return 'core_in';
    if (pz.status === 'in' || pz.status === 'below') return 'probe_in';
    if (cz.status === 'near') return 'core_near';
    if (pz.status === 'near') return 'probe_near';
    if (pz.status === 'far' || cz.status === 'far') return 'far';
    if (pz.status === 'unknown' || cz.status === 'unknown') return 'unknown';
    return 'no_zone';
}

export function isPlus20Gain(avgPrice: number, currentPrice: number): boolean {
    const avg = Number(avgPrice);
    const cur = Number(currentPrice);
    if (!(avg > 0 && cur > 0)) return false;
    return (cur - avg) / avg >= 0.2 - 1e-12;
}

export function buildEnrichedStock(
    stock: StockItem,
    quote: MarketQuote | undefined,
    usdJpy: number
): EnrichedStock {
    const norm = normalizeSymbolInput(stock.symbol, stock.type || stock.currency);
    const isUS = stock.isUS || stock.currency === 'USD' || norm.isUS;
    const isLegacyNonDomestic = !norm.isValid;
    const ticker = norm.isValid ? norm.ticker : '';

    const rawFallbackPrice = stock.shares > 0 ? Number(stock.avgPrice) : 0;
    const fallbackPrice =
        Number.isFinite(rawFallbackPrice) && rawFallbackPrice > 0
            ? Math.min(MAX_STOCK_PRICE, rawFallbackPrice)
            : 0;
    const rawCurrentPrice =
        quote && !quote.isError && Number.isFinite(quote.currentPrice) && quote.currentPrice > 0
            ? quote.currentPrice
            : fallbackPrice;
    const currentPrice = Number.isFinite(rawCurrentPrice) ? Math.min(MAX_STOCK_PRICE, Math.max(0, rawCurrentPrice)) : 0;
    const isPriceError = !quote || Boolean(quote.isError) || isLegacyNonDomestic || !(currentPrice > 0);

    const week52High =
        quote && !quote.isError && Number.isFinite(quote.week52High) && quote.week52High > 0
            ? Math.min(MAX_STOCK_PRICE, quote.week52High)
            : currentPrice;
    const week52Low =
        quote && !quote.isError && Number.isFinite(quote.week52Low) && quote.week52Low > 0
            ? Math.min(MAX_STOCK_PRICE, quote.week52Low)
            : currentPrice;
    const priceChange = quote && !quote.isError && Number.isFinite(quote.priceChange) ? quote.priceChange : 0;
    const priceChangePercent =
        quote && !quote.isError && Number.isFinite(quote.priceChangePercent) ? quote.priceChangePercent : 0;

    const rate = Number.isFinite(Number(usdJpy)) && Number(usdJpy) > 0 ? Number(usdJpy) : DEFAULT_USDJPY_FALLBACK;
    const fx = isUS ? rate : 1;

    const rawShares = Number(stock.shares);
    const isHeld = stock.sheetTarget === 'held' && Number.isFinite(rawShares) && rawShares > 0;
    const shares = isHeld ? Math.min(MAX_STOCK_SHARES, Math.max(0, rawShares)) : 0;
    const rawAvgPrice = Number(stock.avgPrice);
    const avgPrice = isHeld && Number.isFinite(rawAvgPrice) ? Math.min(MAX_STOCK_PRICE, Math.max(0, rawAvgPrice)) : 0;

    const currentPriceJpyRaw = Math.round(currentPrice * fx);
    const currentPriceJpy = Number.isFinite(currentPriceJpyRaw) ? currentPriceJpyRaw : 0;
    const avgPriceJpyRaw = Math.round(avgPrice * fx);
    const avgPriceJpy = Number.isFinite(avgPriceJpyRaw) ? avgPriceJpyRaw : 0;
    const valuationJpyRaw = isHeld ? Math.round(currentPrice * shares * fx) : 0;
    const valuationJpy = Number.isFinite(valuationJpyRaw) ? valuationJpyRaw : 0;
    const costJpyRaw = isHeld ? Math.round(avgPrice * shares * fx) : 0;
    const costJpy = Number.isFinite(costJpyRaw) ? costJpyRaw : 0;
    const profitJpyRaw = isHeld ? valuationJpy - costJpy : 0;
    const profitJpy = Number.isFinite(profitJpyRaw) ? profitJpyRaw : 0;
    const profitRate = isHeld && costJpy > 0 && Number.isFinite(profitJpy / costJpy) ? roundNum((profitJpy / costJpy) * 100, 1) : 0;

    const rawDividend = Number(stock.dividend);
    const dividend = Number.isFinite(rawDividend) ? Math.min(MAX_STOCK_PRICE, Math.max(0, rawDividend)) : 0;
    const annualDividendRaw = isHeld ? dividend * shares : 0;
    const annualDividend = Number.isFinite(annualDividendRaw) ? roundNum(annualDividendRaw, 2) : 0;
    const annualDividendJpyRaw = isHeld ? Math.round(annualDividendRaw * fx) : 0;
    const annualDividendJpy = Number.isFinite(annualDividendJpyRaw) ? annualDividendJpyRaw : 0;

    const rawDropFromAvg = isHeld && avgPrice > 0 && currentPrice > 0 ? ((currentPrice - avgPrice) / avgPrice) * 100 : 0;
    const dropFromAvg = isHeld && avgPrice > 0 && currentPrice > 0 ? roundNum(rawDropFromAvg, 1) : 0;
    const isPlus20FromAvg = Boolean(isHeld && !isPriceError && isPlus20Gain(avgPrice, currentPrice));
    const dividendYield = currentPrice > 0 && dividend > 0 ? roundNum((dividend / currentPrice) * 100, 2) : 0;

    const probeRange = normalizeZoneRange(stock.probeLow, stock.probeHigh);
    const coreRange = normalizeZoneRange(stock.coreLow, stock.coreHigh);
    const probeZone = evaluateZone(currentPrice, probeRange.low, probeRange.high, dividend, isPriceError);
    const coreZone = evaluateZone(currentPrice, coreRange.low, coreRange.high, dividend, isPriceError);
    const lineStatus = deriveLineStatus(probeZone, coreZone);

    const distances = [probeZone.distancePct, coreZone.distancePct].filter((d): d is number => d !== null);
    const nearestLineDistancePct = distances.length > 0 ? Math.min(...distances) : null;

    const purchaseDate = normalizePurchaseDate(stock.purchaseDate);
    const hp = isHeld ? calcHoldingPeriod(purchaseDate) : { valid: false, isOver3Years: false, label: '' };
    const exitPrice = parseOptionalPrice(stock.exitPrice);
    const isBelowExitPrice = Boolean(isHeld && !isPriceError && currentPrice > 0 && exitPrice !== null && currentPrice <= exitPrice);

    return {
        ...stock,
        isUS,
        currency: isUS ? 'USD' : 'JPY',
        type: isUS ? '米国株式' : stock.type || '国内株式',
        priceUnit: isUS ? 'USD' : '円',
        shares,
        avgPrice,
        dividend,
        probeLow: probeRange.low,
        probeHigh: probeRange.high,
        coreLow: coreRange.low,
        coreHigh: coreRange.high,
        strategyFloors: parseStrategyFloors(stock.strategyFloors),
        sector: String(stock.sector || '').trim(),
        purchaseDate,
        exitPrice,
        ticker,
        isHeld,
        isLegacyNonDomestic,
        isPriceError,
        currentPrice,
        currentPriceJpy,
        priceChange,
        priceChangePercent,
        week52High,
        week52Low,
        avgPriceJpy,
        valuationJpy,
        costJpy,
        profitJpy,
        profitRate,
        annualDividend,
        annualDividendJpy,
        rawDropFromAvg,
        dropFromAvg,
        isPlus20FromAvg,
        dividendYield,
        holdingLabel: hp.label,
        isOver3Years: hp.isOver3Years,
        isBelowExitPrice,
        probeZone,
        coreZone,
        lineStatus,
        nearestLineDistancePct,
    };
}

export function formatNativePrice(v: number | null | undefined, isUS: boolean): string {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    if (isUS) {
        const r2 = Math.round(n * 100) / 100;
        const r4 = Math.round(n * 10000) / 10000;
        const maxDigits = Math.abs(r4 - r2) >= 0.0001 ? 4 : 2;
        return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: maxDigits });
    }
    return '¥' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
}

export function formatJpy(v: number | null | undefined): string {
    const n = Math.round(Number(v) || 0);
    return `${n < 0 ? '−' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`;
}

export function formatPct(v: number | null | undefined, digits = 2): string {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    return Number(v).toFixed(digits) + '%';
}

const MAX_SANITIZE_DEPTH = 20;

function isUnsafeObjectKey(key: string): boolean {
    return (
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype' ||
        (key.startsWith('__') && key.endsWith('__'))
    );
}

export function sanitizeForFirestore<T>(obj: T, depth = 0): T {
    if (depth > MAX_SANITIZE_DEPTH) return null as unknown as T;
    if (obj === undefined) return null as unknown as T;
    if (typeof obj === 'number') {
        return (Number.isFinite(obj) ? obj : 0) as unknown as T;
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
        return obj.map((item) => sanitizeForFirestore(item, depth + 1)) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (v !== undefined && !isUnsafeObjectKey(k)) {
            Object.defineProperty(out, k, {
                value: sanitizeForFirestore(v, depth + 1),
                enumerable: true,
                configurable: true,
                writable: true,
            });
        }
    }
    return out as T;
}

export function calculateNisaReservedAmount(
    nisaSettings: NisaSettings,
    targetPayday: Date,
    nextPayday: Date,
    now: Date
): number {
    const rawAmt = Number(nisaSettings?.amount);
    if (!nisaSettings || !nisaSettings.enabled || !Number.isFinite(rawAmt) || rawAmt <= 0) return 0;
    const safeAmt = Math.min(MAX_MONEY_JPY, Math.floor(rawAmt));
    const nisaDay = Math.max(1, Math.min(31, Math.floor(Number(nisaSettings.day) || 1)));

    const startZero = new Date(targetPayday.getFullYear(), targetPayday.getMonth(), targetPayday.getDate());
    const endZero = new Date(nextPayday.getFullYear(), nextPayday.getMonth(), nextPayday.getDate());

    // targetPayday の月〜nextPayday の月までを走査し、サイクル内の NISA 積立日を特定する
    const cursor = new Date(startZero.getFullYear(), startZero.getMonth(), 1);
    const limit = new Date(endZero.getFullYear(), endZero.getMonth(), 1);

    while (cursor.getTime() <= limit.getTime()) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth();
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const actualDay = Math.min(nisaDay, daysInMonth);
        const scheduledDate = new Date(y, m, actualDay);

        if (scheduledDate.getTime() >= startZero.getTime() && scheduledDate.getTime() < endZero.getTime()) {
            const scheduledMonthKey = `${y}-${m}`;
            if (nisaSettings.lastProcessedMonth === scheduledMonthKey) {
                return 0;
            }
            // すでに当月キーで処理済みなら0、未処理なら積立予定額を予約
            const currentMonthKey = `${now.getFullYear()}-${now.getMonth()}`;
            if (nisaSettings.lastProcessedMonth === currentMonthKey && scheduledMonthKey === currentMonthKey) {
                return 0;
            }
            return safeAmt;
        }
        cursor.setMonth(cursor.getMonth() + 1);
    }

    return 0;
}

export function generateStockId(symbol: string, sheetTarget: string): string {
    const clean = canonicalSymbolKey(symbol) || 'STOCK';
    const rand = Math.random().toString(36).slice(2, 7);
    return `${sheetTarget}_${clean}_${Date.now()}_${rand}`;
}

// --- R2: ライン到達・バッジ集計 ---

export function isLineHitStatus(lineStatus: LineStatus): boolean {
    return lineStatus === 'core_in' || lineStatus === 'probe_in';
}

export function countHeldTargetLineHits(stocks: EnrichedStock[]): number {
    return stocks.filter((s) => s.isTarget && isLineHitStatus(s.lineStatus)).length;
}

export function countWatchLineHits(stocks: EnrichedStock[]): number {
    return stocks.filter((s) => isLineHitStatus(s.lineStatus)).length;
}

export function calcFinanceNavBadgeCount(
    heldStocks: EnrichedStock[],
    watchStocks: EnrichedStock[]
): number {
    return countHeldTargetLineHits(heldStocks) + countWatchLineHits(watchStocks);
}

// --- R3: 保有株アラート判定・優先順位ソート・表示分割 ---

export function hasHeldSellOrReviewAlert(
    stock: Pick<EnrichedStock, 'isBelowExitPrice' | 'strategyFloors' | 'isPlus20FromAvg' | 'isOver3Years'>
): boolean {
    if (stock.isBelowExitPrice) return true;
    const is2F = stock.strategyFloors.includes('2F');
    return Boolean(is2F && (stock.isPlus20FromAvg || stock.isOver3Years));
}

export function getHeldActionPriority(stock: EnrichedStock): number {
    if (stock.isBelowExitPrice) return 0; // 🚨 撤退金額到達（isTarget問わず最優先）
    const is2F = stock.strategyFloors.includes('2F');
    if (is2F && stock.isPlus20FromAvg) return 1; // 🔔 2階 +20%出口（isTarget問わず）
    if (is2F && stock.isOver3Years) return 2; // ⏳ 2階 3年以上見直し（isTarget問わず）
    if (!stock.isTarget) return 7; // ⚪ アラートなしの買い増し対象外はすべて最下部
    if (stock.lineStatus === 'core_in') return 3; // 🔥 本命ライン到達（isTarget === true のみ）
    if (stock.lineStatus === 'probe_in') return 4; // ✅ 打診買いライン到達（isTarget === true のみ）
    if (stock.lineStatus === 'core_near' || stock.lineStatus === 'probe_near') return 5; // 👀 接近（isTarget === true のみ）
    return 6; // その他の買い増し対象（far / no_zone / unknown）
}

export function sortHeldStocks(stocks: EnrichedStock[]): EnrichedStock[] {
    return [...stocks].sort((a, b) => {
        const pa = getHeldActionPriority(a);
        const pb = getHeldActionPriority(b);
        if (pa !== pb) return pa - pb;
        return String(a.symbol).localeCompare(String(b.symbol), 'ja', { numeric: true });
    });
}

export function splitHeldStocksForDisplay(sortedStocks: EnrichedStock[]): {
    primaryHeld: EnrichedStock[];
    nonTargetHeld: EnrichedStock[];
} {
    const primaryHeld: EnrichedStock[] = [];
    const nonTargetHeld: EnrichedStock[] = [];
    for (const s of sortedStocks) {
        if (!s.isTarget && !hasHeldSellOrReviewAlert(s)) {
            nonTargetHeld.push(s);
        } else {
            primaryHeld.push(s);
        }
    }
    return { primaryHeld, nonTargetHeld };
}

// --- R4: 国内株・国外株の判定と絞り込み ---

export function isForeignStock(stock: Pick<StockItem, 'isUS' | 'currency' | 'type'>): boolean {
    if (stock.isUS) return true;
    if (stock.currency === 'USD') return true;
    const typeStr = String(stock.type || '').trim();
    return /米国|外国|国外|海外/.test(typeStr);
}

export function matchesMarketFilter(
    stock: Pick<StockItem, 'isUS' | 'currency' | 'type'>,
    filter: MarketFilter
): boolean {
    if (filter === 'all') return true;
    const foreign = isForeignStock(stock);
    return filter === 'foreign' ? foreign : !foreign;
}
