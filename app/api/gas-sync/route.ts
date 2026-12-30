import { StockItem, StockSheetTarget } from '@/app/types';
import {
    MAX_GAS_PASSPHRASE_LEN,
    MAX_STOCK_PRICE,
    MAX_STOCK_SHARES,
    MIN_GAS_PASSPHRASE_LEN,
    formatStrategyFloorsShort,
    generateStockId,
    isAllowedGasRedirectUrl,
    isValidGasWebAppUrl,
    normalizePurchaseDate,
    normalizeSymbolInput,
    normalizeZoneRange,
    parseOptionalNumber,
    parseOptionalPrice,
    parseStrategyFloors,
} from '@/lib/financeUtils';
import { requireApiAuth } from '@/lib/serverAuth';

const MAX_BRIDGE_ROWS_PER_SHEET = 500;
const MAX_GAS_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_GAS_REDIRECTS = 3;
const PLACEHOLDER_PASSPHRASE = 'ここに好きな合言葉を入れてください';

async function readResponseTextWithLimit(res: Response, maxBytes = MAX_GAS_RESPONSE_BYTES): Promise<string> {
    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
        const len = Number(contentLengthHeader);
        if (Number.isFinite(len) && len > maxBytes) {
            throw new Error('Response too large');
        }
    }
    const reader = res.body?.getReader();
    if (!reader) {
        const text = await res.text();
        if (new TextEncoder().encode(text).byteLength > maxBytes) {
            throw new Error('Response too large');
        }
        return text;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => {});
                throw new Error('Response too large');
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8').decode(combined);
}

async function fetchGasJsonSafely(webAppUrl: string, payload: Record<string, unknown>): Promise<string> {
    let currentUrl = webAppUrl;
    let res = await fetch(currentUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: AbortSignal.timeout(25000),
    });

    for (let hop = 0; hop < MAX_GAS_REDIRECTS; hop++) {
        if (res.status >= 200 && res.status < 300) {
            return await readResponseTextWithLimit(res);
        }
        if (res.status === 301 || res.status === 302 || res.status === 303) {
            const location = res.headers.get('location');
            if (!location || !isAllowedGasRedirectUrl(location, currentUrl)) {
                throw new Error('Invalid GAS redirect target');
            }
            const nextUrl = new URL(location.trim(), currentUrl).toString();
            currentUrl = nextUrl;
            // 301/302/303 は合言葉を含めない GET で結果のみ取得する（307/308 は拒否）
            res = await fetch(nextUrl, {
                method: 'GET',
                redirect: 'manual',
                signal: AbortSignal.timeout(20000),
            });
            continue;
        }
        break;
    }

    if (res.status >= 200 && res.status < 300) {
        return await readResponseTextWithLimit(res);
    }
    throw new Error('Unexpected GAS response status');
}

function sanitizeGasError(rawError: unknown, fallback: string): string {
    const msg = typeof rawError === 'string' ? rawError.trim() : '';
    if (!msg) return fallback;
    const safePatterns = [
        /合言葉が一致しません/,
        /合言葉がまだ初期値/,
        /合言葉は12文字以上/,
        /スプレッドシートのURLまたはIDがまだ初期値/,
        /試行回数が上限を超えました/,
        /シート1（保有銘柄）が見つかりませんでした/,
        /「シート2」（購入検討）が見つかりませんでした/,
        /空のデータ（0件）でスプレッドシートを上書き/,
        /リクエストの形式が正しくありません/,
        /送信件数が上限/,
    ];
    if (safePatterns.some((re) => re.test(msg))) {
        return msg;
    }
    return 'スプレッドシート側で処理エラーが発生しました。GASの設定やシート構成を確認してください。';
}

type RawBridgeRow = {
    type?: unknown;
    symbol?: unknown;
    name?: unknown;
    account?: unknown;
    shares?: unknown;
    sharesUnit?: unknown;
    avgPrice?: unknown;
    priceUnit?: unknown;
    dividend?: unknown;
    isTarget?: unknown;
    memo?: unknown;
    probeLow?: unknown;
    probeHigh?: unknown;
    coreLow?: unknown;
    coreHigh?: unknown;
    strategyFloors?: unknown;
    sector?: unknown;
    purchaseDate?: unknown;
    exitPrice?: unknown;
};

function normalizeBridgeRow(raw: RawBridgeRow, sheetTarget: StockSheetTarget): StockItem | null {
    const rawSymbol = String(raw.symbol ?? '').trim();
    if (!rawSymbol) return null;

    const rawType = String(raw.type ?? '').trim();
    const rawPriceUnit = String(raw.priceUnit ?? '').trim();
    const looksUS = rawType.includes('米国') || rawPriceUnit.toUpperCase() === 'USD';
    const norm = normalizeSymbolInput(rawSymbol, looksUS ? '米国株式' : rawType || rawPriceUnit);

    const isUS = norm.isValid ? norm.isUS : looksUS;
    const currency: 'JPY' | 'USD' = isUS ? 'USD' : 'JPY';
    const cleanSymbol = norm.cleanSymbol || rawSymbol.toUpperCase();
    if (!norm.isValid && !/^[A-Z0-9.\-]{1,20}$/.test(cleanSymbol)) return null;

    const parsedShares = parseOptionalNumber(raw.shares) ?? 0;
    const shares = Math.max(0, Math.min(MAX_STOCK_SHARES, parsedShares));
    if (sheetTarget === 'held' && shares <= 0) return null;

    const parsedAvgPrice = parseOptionalNumber(raw.avgPrice) ?? 0;
    const avgPrice = Math.max(0, Math.min(MAX_STOCK_PRICE, parsedAvgPrice));
    const parsedDividend = parseOptionalNumber(raw.dividend) ?? 0;
    const dividend = Math.max(0, Math.min(MAX_STOCK_PRICE, parsedDividend));

    const probeRange = normalizeZoneRange(raw.probeLow, raw.probeHigh);
    const coreRange = normalizeZoneRange(raw.coreLow, raw.coreHigh);
    const exitPrice = parseOptionalPrice(raw.exitPrice);

    const rawTarget = String(raw.isTarget ?? '').trim();
    const isTarget =
        sheetTarget === 'held'
            ? raw.isTarget === true || rawTarget === '○' || rawTarget.toUpperCase() === 'TRUE'
            : false;

    const defaultAccount = sheetTarget === 'held' ? 'NISA成長投資枠' : '購入検討中';
    const account = (String(raw.account ?? '').trim() || defaultAccount).slice(0, 50);

    return {
        id: generateStockId(cleanSymbol, sheetTarget),
        sheetTarget,
        type: (isUS ? '米国株式' : norm.isValid ? norm.stockType : rawType || '国内株式').slice(0, 30),
        symbol: cleanSymbol.slice(0, 20),
        isUS,
        currency,
        name: (String(raw.name ?? '').trim() || cleanSymbol).slice(0, 100),
        account,
        shares: sheetTarget === 'held' ? shares : 0,
        sharesUnit: (String(raw.sharesUnit ?? '').trim() || '株').slice(0, 10),
        avgPrice: sheetTarget === 'held' ? avgPrice : 0,
        priceUnit: (isUS ? 'USD' : rawPriceUnit || '円').slice(0, 10),
        dividend,
        isTarget,
        memo: String(raw.memo ?? '').trim().slice(0, 500),
        probeLow: probeRange.low,
        probeHigh: probeRange.high,
        coreLow: coreRange.low,
        coreHigh: coreRange.high,
        strategyFloors: parseStrategyFloors(raw.strategyFloors),
        sector: String(raw.sector ?? '').trim().slice(0, 50),
        purchaseDate: normalizePurchaseDate(raw.purchaseDate),
        exitPrice,
    };
}

function serializeStockItemForBridge(item: StockItem, target: 'held' | 'watch') {
    const isUS = Boolean(item.isUS || item.currency === 'USD' || String(item.type || '').includes('米国'));
    const rawShares = Number(item.shares);
    const rawAvgPrice = Number(item.avgPrice);
    const rawDividend = Number(item.dividend);
    const safeShares = Number.isFinite(rawShares) ? Math.max(0, Math.min(MAX_STOCK_SHARES, rawShares)) : 0;
    const safeAvgPrice = Number.isFinite(rawAvgPrice) ? Math.max(0, Math.min(MAX_STOCK_PRICE, rawAvgPrice)) : 0;
    const safeDividend = Number.isFinite(rawDividend) ? Math.max(0, Math.min(MAX_STOCK_PRICE, rawDividend)) : 0;
    return {
        type: String(item.type || (isUS ? '米国株式' : '国内株式')).trim().slice(0, 30),
        symbol: String(item.symbol || '').trim().slice(0, 20),
        name: String(item.name || item.symbol || '').trim().slice(0, 100),
        account: String(item.account || (target === 'held' ? 'NISA成長投資枠' : '購入検討中')).trim().slice(0, 50),
        shares: target === 'held' ? safeShares : 0,
        sharesUnit: String(item.sharesUnit || '株').trim().slice(0, 10),
        avgPrice: target === 'held' ? safeAvgPrice : 0,
        priceUnit: String(item.priceUnit || (isUS ? 'USD' : '円')).trim().slice(0, 10),
        dividend: safeDividend,
        isTarget: target === 'held' ? Boolean(item.isTarget) : false,
        memo: String(item.memo || '').trim().slice(0, 500),
        probeLow: item.probeLow ?? null,
        probeHigh: item.probeHigh ?? null,
        coreLow: item.coreLow ?? null,
        coreHigh: item.coreHigh ?? null,
        strategyFloors: formatStrategyFloorsShort(item.strategyFloors || []),
        sector: String(item.sector || '').trim().slice(0, 50),
        purchaseDate: normalizePurchaseDate(item.purchaseDate),
        exitPrice: item.exitPrice ?? null,
    };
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

        const action = body.action === 'write' ? 'write' : 'read';
        const webAppUrl = typeof body.webAppUrl === 'string' ? body.webAppUrl.trim() : '';
        const passphrase = typeof body.passphrase === 'string' ? body.passphrase.trim() : '';

        if (!webAppUrl || !isValidGasWebAppUrl(webAppUrl)) {
            return Response.json(
                {
                    ok: false,
                    error: 'GASのウェブアプリURLが正しくありません。「https://script.google.com/macros/s/.../exec」の形式で入力してください。',
                },
                { status: 400 }
            );
        }

        if (
            passphrase.length < MIN_GAS_PASSPHRASE_LEN ||
            passphrase.length > MAX_GAS_PASSPHRASE_LEN ||
            passphrase === PLACEHOLDER_PASSPHRASE
        ) {
            return Response.json(
                {
                    ok: false,
                    error: `合言葉（パスフレーズ）は${MIN_GAS_PASSPHRASE_LEN}〜${MAX_GAS_PASSPHRASE_LEN}文字の推測されにくい文字で入力してください。`,
                },
                { status: 400 }
            );
        }

        if (action === 'write') {
            const writeSheets: Array<'held' | 'watch'> = Array.isArray(body.sheets)
                ? body.sheets.filter((s: unknown): s is 'held' | 'watch' => s === 'held' || s === 'watch')
                : ['held', 'watch'];

            if (writeSheets.length === 0) {
                return Response.json(
                    { ok: false, error: '送信先のシート（保有銘柄・購入検討）を選んでください。' },
                    { status: 400 }
                );
            }

            const sheetsData: {
                held?: ReturnType<typeof serializeStockItemForBridge>[];
                watch?: ReturnType<typeof serializeStockItemForBridge>[];
            } = {};

            if (writeSheets.includes('held')) {
                const rawHeld = Array.isArray(body.heldStocks) ? (body.heldStocks as StockItem[]) : null;
                if (!rawHeld) {
                    return Response.json(
                        { ok: false, error: '保有銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信を中止しました。' },
                        { status: 400 }
                    );
                }
                if (rawHeld.length > MAX_BRIDGE_ROWS_PER_SHEET) {
                    return Response.json(
                        { ok: false, error: `保有銘柄は一度に${MAX_BRIDGE_ROWS_PER_SHEET}件まで送信できます。` },
                        { status: 400 }
                    );
                }
                sheetsData.held = rawHeld
                    .filter((item) => item && typeof item === 'object' && String(item.symbol || '').trim())
                    .map((item) => serializeStockItemForBridge(item, 'held'));
                if (sheetsData.held.length === 0) {
                    return Response.json(
                        { ok: false, error: '保有銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信を中止しました。' },
                        { status: 400 }
                    );
                }
            }
            if (writeSheets.includes('watch')) {
                const rawWatch = Array.isArray(body.watchStocks) ? (body.watchStocks as StockItem[]) : null;
                if (!rawWatch) {
                    return Response.json(
                        { ok: false, error: '検討銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信を中止しました。' },
                        { status: 400 }
                    );
                }
                if (rawWatch.length > MAX_BRIDGE_ROWS_PER_SHEET) {
                    return Response.json(
                        { ok: false, error: `検討銘柄は一度に${MAX_BRIDGE_ROWS_PER_SHEET}件まで送信できます。` },
                        { status: 400 }
                    );
                }
                sheetsData.watch = rawWatch
                    .filter((item) => item && typeof item === 'object' && String(item.symbol || '').trim())
                    .map((item) => serializeStockItemForBridge(item, 'watch'));
                if (sheetsData.watch.length === 0) {
                    return Response.json(
                        { ok: false, error: '検討銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信を中止しました。' },
                        { status: 400 }
                    );
                }
            }

            const rawText = await fetchGasJsonSafely(webAppUrl, {
                token: passphrase,
                action: 'write',
                sheetsData,
            });
            let parsed: {
                ok?: boolean;
                action?: string;
                error?: string;
                written?: { held?: number; watch?: number };
            };

            try {
                parsed = JSON.parse(rawText);
            } catch {
                return Response.json(
                    {
                        ok: false,
                        error: 'スプレッドシート側から正しい応答が返ってきませんでした。GASの公開設定とURLを確認してください。',
                    },
                    { status: 502 }
                );
            }

            if (!parsed.ok) {
                return Response.json(
                    {
                        ok: false,
                        error: sanitizeGasError(
                            parsed.error,
                            'スプレッドシートへの書き込みが拒否されました。合言葉を確認してください。'
                        ),
                    },
                    { status: 401 }
                );
            }

            if (parsed.action !== 'write') {
                return Response.json(
                    {
                        ok: false,
                        error: 'GAS側のプログラムがまだ古い「読み取り専用」のままです。最新のコードに貼り替えて、新しいバージョンで再デプロイしてください。',
                    },
                    { status: 409 }
                );
            }

            return Response.json({
                ok: true,
                action: 'write',
                written: parsed.written || {},
                pushedAt: new Date().toISOString(),
            });
        }

        const requestedSheets: StockSheetTarget[] = Array.isArray(body.sheets)
            ? body.sheets.filter((s: unknown): s is StockSheetTarget =>
                  s === 'held' || s === 'watch' || s === 'recommended'
              )
            : ['held', 'watch', 'recommended'];

        const rawText = await fetchGasJsonSafely(webAppUrl, {
            token: passphrase,
            action: 'read',
            sheets: requestedSheets,
        });
        let parsed: {
            ok?: boolean;
            error?: string;
            held?: RawBridgeRow[];
            watch?: RawBridgeRow[];
            recommended?: RawBridgeRow[];
        };

        try {
            parsed = JSON.parse(rawText);
        } catch {
            return Response.json(
                {
                    ok: false,
                    error: 'スプレッドシート側から正しいデータが返ってきませんでした。GASの公開設定で「アクセスできるユーザー」が「全員」になっているか、URLが正しいか確認してください。',
                },
                { status: 502 }
            );
        }

        if (!parsed.ok) {
            return Response.json(
                {
                    ok: false,
                    error: sanitizeGasError(
                        parsed.error,
                        'スプレッドシート側で拒否されました。合言葉を確認してください。'
                    ),
                },
                { status: 401 }
            );
        }

        const normalizeList = (rows: unknown, target: StockSheetTarget): StockItem[] => {
            if (!Array.isArray(rows)) return [];
            const list: StockItem[] = [];
            for (const row of rows) {
                if (list.length >= MAX_BRIDGE_ROWS_PER_SHEET) break;
                if (!row || typeof row !== 'object') continue;
                const item = normalizeBridgeRow(row as RawBridgeRow, target);
                if (item) list.push(item);
            }
            return list;
        };

        const syncedAt = new Date().toISOString();

        return Response.json({
            ok: true,
            held: normalizeList(parsed.held, 'held'),
            watch: normalizeList(parsed.watch, 'watch'),
            recommended: normalizeList(parsed.recommended, 'recommended'),
            syncedAt,
        });
    } catch (err) {
        const msg = err instanceof Error && err.name === 'TimeoutError'
            ? 'スプレッドシート側の応答がタイムアウトしました。少し時間を置いてもう一度お試しください。'
            : 'スプレッドシートへの接続に失敗しました。URLと通信環境を確認してください。';
        return Response.json({ ok: false, error: msg }, { status: 502 });
    }
}
