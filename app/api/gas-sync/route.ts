import { StockItem, StockSheetTarget } from '@/app/types';
import {
    formatStrategyFloorsShort,
    generateStockId,
    normalizePurchaseDate,
    normalizeSymbolInput,
    normalizeZoneRange,
    parseOptionalNumber,
    parseOptionalPrice,
    parseStrategyFloors,
} from '@/lib/financeUtils';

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

function isAllowedGasUrl(rawUrl: string): boolean {
    try {
        const u = new URL(rawUrl.trim());
        return (
            u.protocol === 'https:' &&
            u.hostname === 'script.google.com' &&
            u.pathname.startsWith('/macros/s/')
        );
    } catch {
        return false;
    }
}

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

    const shares = parseOptionalNumber(raw.shares) ?? 0;
    if (sheetTarget === 'held' && shares <= 0) return null;

    const avgPrice = parseOptionalNumber(raw.avgPrice) ?? 0;
    const dividend = Math.max(0, parseOptionalNumber(raw.dividend) ?? 0);

    const probeRange = normalizeZoneRange(raw.probeLow, raw.probeHigh);
    const coreRange = normalizeZoneRange(raw.coreLow, raw.coreHigh);
    const exitPrice = parseOptionalPrice(raw.exitPrice);

    const rawTarget = String(raw.isTarget ?? '').trim();
    const isTarget =
        sheetTarget === 'held'
            ? raw.isTarget === true || rawTarget === '○' || rawTarget.toUpperCase() === 'TRUE'
            : false;

    const defaultAccount = sheetTarget === 'held' ? 'NISA成長投資枠' : '購入検討中';
    const account = String(raw.account ?? '').trim() || defaultAccount;

    return {
        id: generateStockId(cleanSymbol, sheetTarget),
        sheetTarget,
        type: isUS ? '米国株式' : norm.isValid ? norm.stockType : rawType || '国内株式',
        symbol: cleanSymbol,
        isUS,
        currency,
        name: String(raw.name ?? '').trim() || cleanSymbol,
        account,
        shares: sheetTarget === 'held' ? shares : 0,
        sharesUnit: String(raw.sharesUnit ?? '').trim() || '株',
        avgPrice: sheetTarget === 'held' ? avgPrice : 0,
        priceUnit: isUS ? 'USD' : rawPriceUnit || '円',
        dividend,
        isTarget,
        memo: String(raw.memo ?? '').trim(),
        probeLow: probeRange.low,
        probeHigh: probeRange.high,
        coreLow: coreRange.low,
        coreHigh: coreRange.high,
        strategyFloors: parseStrategyFloors(raw.strategyFloors),
        sector: String(raw.sector ?? '').trim(),
        purchaseDate: normalizePurchaseDate(raw.purchaseDate),
        exitPrice,
    };
}

function serializeStockItemForBridge(item: StockItem, target: 'held' | 'watch') {
    const isUS = Boolean(item.isUS || item.currency === 'USD' || String(item.type || '').includes('米国'));
    return {
        type: String(item.type || (isUS ? '米国株式' : '国内株式')).trim(),
        symbol: String(item.symbol || '').trim(),
        name: String(item.name || item.symbol || '').trim(),
        account: String(item.account || (target === 'held' ? 'NISA成長投資枠' : '購入検討中')).trim(),
        shares: target === 'held' ? Number(item.shares) || 0 : 0,
        sharesUnit: String(item.sharesUnit || '株').trim(),
        avgPrice: target === 'held' ? Number(item.avgPrice) || 0 : 0,
        priceUnit: String(item.priceUnit || (isUS ? 'USD' : '円')).trim(),
        dividend: Math.max(0, Number(item.dividend) || 0),
        isTarget: target === 'held' ? Boolean(item.isTarget) : false,
        memo: String(item.memo || '').trim(),
        probeLow: item.probeLow ?? null,
        probeHigh: item.probeHigh ?? null,
        coreLow: item.coreLow ?? null,
        coreHigh: item.coreHigh ?? null,
        strategyFloors: formatStrategyFloorsShort(item.strategyFloors || []),
        sector: String(item.sector || '').trim(),
        purchaseDate: normalizePurchaseDate(item.purchaseDate),
        exitPrice: item.exitPrice ?? null,
    };
}

export async function POST(req: Request) {
    try {
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return Response.json({ ok: false, error: 'リクエスト形式が不正です' }, { status: 400 });
        }

        const action = body.action === 'write' ? 'write' : 'read';
        const webAppUrl = typeof body.webAppUrl === 'string' ? body.webAppUrl.trim() : '';
        const passphrase = typeof body.passphrase === 'string' ? body.passphrase.trim() : '';

        if (!webAppUrl || !isAllowedGasUrl(webAppUrl)) {
            return Response.json(
                {
                    ok: false,
                    error: 'GASのウェブアプリURLが正しくありません。「https://script.google.com/macros/s/...」の形式で入力してください。',
                },
                { status: 400 }
            );
        }

        if (!passphrase) {
            return Response.json(
                { ok: false, error: '合言葉（パスフレーズ）を入力してください。' },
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
                const rawHeld = Array.isArray(body.heldStocks) ? (body.heldStocks as StockItem[]) : [];
                sheetsData.held = rawHeld
                    .filter((item) => item && typeof item === 'object' && String(item.symbol || '').trim())
                    .map((item) => serializeStockItemForBridge(item, 'held'));
            }
            if (writeSheets.includes('watch')) {
                const rawWatch = Array.isArray(body.watchStocks) ? (body.watchStocks as StockItem[]) : [];
                sheetsData.watch = rawWatch
                    .filter((item) => item && typeof item === 'object' && String(item.symbol || '').trim())
                    .map((item) => serializeStockItemForBridge(item, 'watch'));
            }

            const gasRes = await fetch(webAppUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'text/plain;charset=utf-8',
                },
                body: JSON.stringify({
                    token: passphrase,
                    action: 'write',
                    sheetsData,
                }),
                redirect: 'follow',
                signal: AbortSignal.timeout(25000),
            });

            const rawText = await gasRes.text();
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
                        error: parsed.error || 'スプレッドシートへの書き込みが拒否されました。合言葉を確認してください。',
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

        const gasRes = await fetch(webAppUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                token: passphrase,
                action: 'read',
                sheets: requestedSheets,
            }),
            redirect: 'follow',
            signal: AbortSignal.timeout(25000),
        });

        const rawText = await gasRes.text();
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
                    error: parsed.error || 'スプレッドシート側で拒否されました。合言葉を確認してください。',
                },
                { status: 401 }
            );
        }

        const normalizeList = (rows: unknown, target: StockSheetTarget): StockItem[] => {
            if (!Array.isArray(rows)) return [];
            const list: StockItem[] = [];
            for (const row of rows) {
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
