import React, { useState } from 'react';
import { StockItem } from '@/app/types';
import {
    canonicalSymbolKey,
    formatNativePrice,
    generateStockId,
    normalizeSymbolInput,
    normalizeZoneRange,
    parseStrategyFloors,
} from '@/lib/financeUtils';
import { getAuthJsonHeaders } from '@/lib/clientAuth';
import { BUTTON_MAIN, BUTTON_SUB, Dialog, Field, INPUT, Segmented } from '../ui';
import { EMPTY_STOCK_FORM, SectorInput, StockFields, StockForm, readStockNumbers } from './StockFields';

type Lookup = {
    found: boolean;
    symbol: string;
    isUS: boolean;
    name: string;
    currentPrice: number;
    week52High: number;
    week52Low: number;
    error?: string;
};

const CODE_ERROR = '証券コード（例：8306、130A）か、米国株のティッカー（例：AAPL、VYM）を入れてください';

export const MARKET_OPTIONS = [
    { id: 'JP', label: '日本株' },
    { id: 'US', label: '米国株' },
] as const;

export const AddWatchDialog = ({
    watchStocks,
    onAdd,
    onClose,
}: {
    watchStocks: StockItem[];
    onAdd: (item: StockItem) => Promise<void>;
    onClose: () => void;
}) => {
    const [market, setMarket] = useState<'JP' | 'US'>('JP');
    const [code, setCode] = useState('');
    const [account, setAccount] = useState('');
    const [form, setForm] = useState(EMPTY_STOCK_FORM);
    const [error, setError] = useState('');
    const [lookup, setLookup] = useState<Lookup | null>(null);
    const [isLookingUp, setIsLookingUp] = useState(false);
    const [isAdding, setIsAdding] = useState(false);
    const isUS = market === 'US';
    const update = (patch: Partial<StockForm>) => setForm((prev) => ({ ...prev, ...patch }));

    const lookUp = async () => {
        const norm = normalizeSymbolInput(code, market);
        if (!norm.isValid || !norm.cleanSymbol) return setError(CODE_ERROR);
        setError('');
        setMarket(norm.market === 'US' ? 'US' : 'JP');
        setIsLookingUp(true);
        try {
            const headers = await getAuthJsonHeaders();
            const res = await fetch('/api/stocks', {
                method: 'POST',
                headers,
                body: JSON.stringify({ action: 'lookup', code: norm.cleanSymbol, hint: market }),
            });
            const data: Lookup = await res.json().catch(() => ({
                found: false,
                symbol: norm.cleanSymbol,
                isUS: norm.isUS,
                name: '',
                currentPrice: 0,
                week52High: 0,
                week52Low: 0,
                error: '株価情報の取得に失敗しました。',
            }));
            if (!res.ok) {
                setLookup({
                    found: false,
                    symbol: norm.cleanSymbol,
                    isUS: norm.isUS,
                    name: '',
                    currentPrice: 0,
                    week52High: 0,
                    week52Low: 0,
                    error: data.error || 'ログイン状態を確認してからもう一度お試しください。',
                });
                return;
            }
            setLookup(data);
            if (data.found) {
                setMarket(data.isUS ? 'US' : 'JP');
                if (!form.name.trim() && data.name) update({ name: data.name });
                if (data.symbol) setCode(data.symbol);
            }
        } catch {
            setLookup({
                found: false,
                symbol: norm.cleanSymbol,
                isUS: norm.isUS,
                name: '',
                currentPrice: 0,
                week52High: 0,
                week52Low: 0,
                error: '通信できず、株価を取得できませんでした。',
            });
        } finally {
            setIsLookingUp(false);
        }
    };

    const add = async () => {
        const norm = normalizeSymbolInput(code, market);
        if (!norm.isValid || !norm.cleanSymbol) return setError(CODE_ERROR);
        const numbers = readStockNumbers(form);
        if (typeof numbers === 'string') return setError(numbers);

        const isSameSymbol = (symbol: string) => canonicalSymbolKey(symbol) === canonicalSymbolKey(norm.cleanSymbol);
        const duplicate = watchStocks.find((s) => isSameSymbol(s.symbol));
        if (
            duplicate &&
            !confirm(`「${duplicate.name}（${duplicate.symbol}）」はすでに検討中です。それでも追加しますか？`)
        ) {
            return;
        }

        const foundName = lookup?.found && isSameSymbol(lookup.symbol) ? lookup.name : '';
        const probe = normalizeZoneRange(numbers.probeLow, numbers.probeHigh);
        const core = normalizeZoneRange(numbers.coreLow, numbers.coreHigh);
        setError('');
        setIsAdding(true);
        try {
            await onAdd({
                id: generateStockId(norm.cleanSymbol, 'watch'),
                sheetTarget: 'watch',
                type: norm.stockType,
                symbol: norm.cleanSymbol,
                isUS: norm.isUS,
                currency: norm.isUS ? 'USD' : 'JPY',
                name: (form.name.trim() || foundName || norm.cleanSymbol).slice(0, 100),
                account: (account.trim() || '購入検討中').slice(0, 50),
                shares: 0,
                sharesUnit: '株',
                avgPrice: 0,
                priceUnit: norm.priceUnit,
                dividend: numbers.dividend,
                isTarget: false,
                memo: form.memo.trim().slice(0, 500),
                probeLow: probe.low,
                probeHigh: probe.high,
                coreLow: core.low,
                coreHigh: core.high,
                strategyFloors: parseStrategyFloors(form.floors),
                sector: form.sector.trim().slice(0, 50),
                purchaseDate: '',
                exitPrice: numbers.exitPrice,
            });
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : '銘柄の追加に失敗しました。通信環境を確認してください。');
        } finally {
            setIsAdding(false);
        }
    };

    return (
        <Dialog title="検討する銘柄を追加" onClose={onClose}>
            <div className="space-y-4">
                <Segmented label="市場" options={MARKET_OPTIONS} value={market} onChange={setMarket} />
                <div>
                    <div className="flex items-end gap-2">
                        <Field label={isUS ? 'ティッカー' : '証券コード'} className="min-w-0 flex-1">
                            <input
                                type="text"
                                autoCapitalize="characters"
                                maxLength={20}
                                className={`${INPUT} uppercase placeholder:normal-case`}
                                placeholder={isUS ? '例：VYM' : '例：8306'}
                                value={code}
                                onChange={(e) => {
                                    const next = e.target.value.slice(0, 20);
                                    setCode(next);
                                    const norm = normalizeSymbolInput(next, market);
                                    if (norm.isValid && norm.market !== 'UNKNOWN') setMarket(norm.market);
                                }}
                            />
                        </Field>
                        <button
                            type="button"
                            disabled={isLookingUp}
                            onClick={lookUp}
                            className={`${BUTTON_SUB} shrink-0`}
                        >
                            {isLookingUp ? '調べています' : '調べる'}
                        </button>
                    </div>
                    {lookup && (
                        <p role="status" className="mt-2 text-sm">
                            {lookup.found ? (
                                <>
                                    <b>{lookup.name || lookup.symbol}</b>
                                    {`　いま ${formatNativePrice(lookup.currentPrice, lookup.isUS)}`}
                                </>
                            ) : (
                                `${lookup.error || '見つかりませんでした。'}銘柄名を入れれば、そのまま追加できます。`
                            )}
                        </p>
                    )}
                </div>
                <Field label="銘柄名">
                    <input
                        type="text"
                        maxLength={100}
                        className={INPUT}
                        value={form.name}
                        onChange={(e) => update({ name: e.target.value.slice(0, 100) })}
                    />
                </Field>
                <StockFields
                    form={form}
                    onChange={update}
                    isUS={isUS}
                    quote={
                        lookup?.found
                            ? {
                                  currentPrice: lookup.currentPrice,
                                  week52Low: lookup.week52Low,
                                  week52High: lookup.week52High,
                              }
                            : null
                    }
                />
                <div className="grid grid-cols-2 gap-3">
                    <SectorInput value={form.sector} onChange={(sector) => update({ sector })} />
                    <Field label="買う予定の口座">
                        <input
                            type="text"
                            maxLength={50}
                            className={INPUT}
                            placeholder="例：NISA"
                            value={account}
                            onChange={(e) => setAccount(e.target.value.slice(0, 50))}
                        />
                    </Field>
                </div>
                {error && (
                    <p role="alert" className="text-sm text-alert">
                        {error}
                    </p>
                )}
                <button type="button" disabled={isAdding} onClick={add} className={`${BUTTON_MAIN} w-full`}>
                    {isAdding ? '追加しています' : '検討に追加'}
                </button>
            </div>
        </Dialog>
    );
};
