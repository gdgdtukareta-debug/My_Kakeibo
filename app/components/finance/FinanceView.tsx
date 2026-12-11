import React, { useCallback, useMemo, useState } from 'react';
import {
    DividendSettings,
    EnrichedStock,
    GasSyncConfig,
    MarketFilter,
    MarketQuote,
    PortfolioData,
    StockItem,
    StockSheetTarget,
    StrategyFloor,
} from '@/app/types';
import {
    DEFAULT_USDJPY_FALLBACK,
    SECTOR_OPTIONS,
    buildEnrichedStock,
    canonicalSymbolKey,
    countHeldTargetLineHits,
    countWatchLineHits,
    formatJpy,
    formatNativePrice,
    generateStockId,
    matchesMarketFilter,
    normalizeSymbolInput,
    normalizeZoneRange,
    parseOptionalNumber,
    parseOptionalPrice,
    parseStrategyFloors,
    roundNum,
    sortHeldStocks,
    splitHeldStocksForDisplay,
} from '@/lib/financeUtils';
import { BalanceBoard, FloorFilterValue } from './BalanceBoard';
import { FloorSelector } from './FloorSelector';
import { GasSyncPanel, SyncMergeMode } from './GasSyncPanel';
import { StockCard } from './StockCard';
import { DividendModal, TradeModal, TradeModalState } from './TradeAndDividendModals';
import { ZoneBar } from './ZoneBar';

type FinanceTab = 'held' | 'watch' | 'recommended' | 'sync';
type HeldFilter = 'all' | 'line' | 'exit' | 'floor2' | 'off';
type WatchFilter = 'all' | 'in' | 'near' | 'none';
type WatchSort = 'near' | 'yield' | 'coreYield' | 'code';

type FinanceViewProps = {
    portfolio: PortfolioData;
    marketQuotes: Record<string, MarketQuote>;
    usdJpy: number;
    isFxFallback: boolean;
    quotesUpdatedAt: string;
    quotesLoading: boolean;
    investCash: number;
    nisaReserved: number;
    availableForStock: number;
    dividendSettings: DividendSettings;
    onRefreshQuotes: (forceRefresh?: boolean) => Promise<void>;
    onUpdatePortfolio: (next: PortfolioData) => Promise<void>;
    onTradeBuyExisting: (params: {
        targetSheet: 'held' | 'watch';
        stockId: string;
        shares: number;
        price: number;
        purchaseDate: string;
        deductFromWallet: boolean;
    }) => Promise<string>;
    onTradeSell: (params: {
        stockId: string;
        shares: number;
        price: number;
        returnToWallet: boolean;
    }) => Promise<string>;
    onTradeNew: (params: {
        symbol: string;
        name: string;
        shares: number;
        avgPrice: number;
        dividend: number;
        account: string;
        sector: string;
        purchaseDate: string;
        exitPrice: number | null;
        memo: string;
        isTarget: boolean;
        strategyFloors: StrategyFloor[];
        isUS: boolean;
        deductFromWallet: boolean;
    }) => Promise<string>;
    onRecordDividend: (params: {
        stockSymbol?: string;
        stockName?: string;
        amountJpy: number;
        date: string;
        memo: string;
        distribution: DividendSettings;
    }) => Promise<string>;
    onSyncGas: (
        sheets: StockSheetTarget[],
        mergeMode: SyncMergeMode,
        overrideConfig?: GasSyncConfig
    ) => Promise<{ message: string }>;
    onPushGas: (
        sheets: Array<'held' | 'watch'>,
        overrideConfig?: GasSyncConfig
    ) => Promise<{ message: string }>;
};

const LINE_PRIORITY: Record<string, number> = {
    core_in: 0,
    probe_in: 1,
    core_near: 2,
    probe_near: 3,
    far: 4,
    no_zone: 5,
    unknown: 6,
};

export const FinanceView: React.FC<FinanceViewProps> = ({
    portfolio,
    marketQuotes,
    usdJpy,
    isFxFallback,
    quotesUpdatedAt,
    quotesLoading,
    investCash,
    nisaReserved,
    availableForStock,
    dividendSettings,
    onRefreshQuotes,
    onUpdatePortfolio,
    onTradeBuyExisting,
    onTradeSell,
    onTradeNew,
    onRecordDividend,
    onSyncGas,
    onPushGas,
}) => {
    const [activeTab, setActiveTab] = useState<FinanceTab>('held');
    const [heldFilter, setHeldFilter] = useState<HeldFilter>('all');
    const [heldFloorFilter, setHeldFloorFilter] = useState<FloorFilterValue>('all');
    const [heldMarketFilter, setHeldMarketFilter] = useState<MarketFilter>('all');
    const [watchFilter, setWatchFilter] = useState<WatchFilter>('all');
    const [watchFloorFilter, setWatchFloorFilter] = useState<FloorFilterValue>('all');
    const [watchMarketFilter, setWatchMarketFilter] = useState<MarketFilter>('all');
    const [watchSort, setWatchSort] = useState<WatchSort>('near');
    const [toastMsg, setToastMsg] = useState<string>('');

    const [tradeModal, setTradeModal] = useState<TradeModalState>({
        open: false,
        mode: 'existing',
        selectedKey: '',
    });
    const [dividendModalOpen, setDividendModalOpen] = useState(false);

    // 購入検討追加フォーム状態
    const [showAddWatch, setShowAddWatch] = useState(false);
    const [addMarket, setAddMarket] = useState<'JP' | 'US'>('JP');
    const [addCode, setAddCode] = useState('');
    const [addName, setAddName] = useState('');
    const [addAccount, setAddAccount] = useState('');
    const [addSector, setAddSector] = useState('');
    const [addExit, setAddExit] = useState('');
    const [addFloors, setAddFloors] = useState<StrategyFloor[]>([]);
    const [addPl, setAddPl] = useState('');
    const [addPh, setAddPh] = useState('');
    const [addCl, setAddCl] = useState('');
    const [addCh, setAddCh] = useState('');
    const [addDiv, setAddDiv] = useState('');
    const [addMemo, setAddMemo] = useState('');
    const [addErr, setAddErr] = useState('');
    const [lookupLoading, setLookupLoading] = useState(false);
    const [lookupResult, setLookupResult] = useState<{
        found: boolean;
        symbol: string;
        isUS: boolean;
        name: string;
        currentPrice: number;
        week52High: number;
        week52Low: number;
        priceChange: number;
        priceChangePercent: number;
        error?: string;
    } | null>(null);
    const [addingWatch, setAddingWatch] = useState(false);

    const showToast = (msg: string) => {
        setToastMsg(msg);
        setTimeout(() => {
            setToastMsg((prev) => (prev === msg ? '' : prev));
        }, 3800);
    };

    const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;

    const enrichList = useCallback(
        (items: StockItem[]): EnrichedStock[] =>
            items.map((item) => {
                const norm = normalizeSymbolInput(item.symbol, item.type || item.currency);
                const q = norm.ticker ? marketQuotes[norm.ticker] : undefined;
                return buildEnrichedStock(item, q, rate);
            }),
        [marketQuotes, rate]
    );

    const enrichedHeld = useMemo(
        () => sortHeldStocks(enrichList(portfolio.heldStocks || [])),
        [portfolio.heldStocks, enrichList]
    );

    const enrichedWatch = useMemo(
        () => enrichList(portfolio.watchStocks || []),
        [portfolio.watchStocks, enrichList]
    );
    const enrichedRecommended = useMemo(
        () => enrichList(portfolio.recommendedStocks || []),
        [portfolio.recommendedStocks, enrichList]
    );

    const heldHitCount = useMemo(() => countHeldTargetLineHits(enrichedHeld), [enrichedHeld]);
    const watchHitCount = useMemo(() => countWatchLineHits(enrichedWatch), [enrichedWatch]);

    const totals = useMemo(() => {
        const valuation = enrichedHeld.reduce((sum, s) => sum + s.valuationJpy, 0);
        const cost = enrichedHeld.reduce((sum, s) => sum + s.costJpy, 0);
        const annualDividend = enrichedHeld.reduce((sum, s) => sum + s.annualDividendJpy, 0);
        const profit = valuation - cost;
        const profitRate = cost > 0 ? roundNum((profit / cost) * 100, 1) : 0;
        return { valuation, cost, profit, profitRate, annualDividend };
    }, [enrichedHeld]);

    const filteredHeld = useMemo(() => {
        return enrichedHeld.filter((s) => {
            const matchCat =
                heldFilter === 'all' ||
                (heldFilter === 'off' && !s.isTarget) ||
                (heldFilter === 'line' &&
                    s.isTarget &&
                    ['core_in', 'probe_in', 'core_near', 'probe_near'].includes(s.lineStatus)) ||
                (heldFilter === 'exit' && s.isBelowExitPrice) ||
                (heldFilter === 'floor2' &&
                    s.strategyFloors.includes('2F') &&
                    (s.isPlus20FromAvg || s.isOver3Years));

            const matchFloor =
                heldFloorFilter === 'all' ||
                (heldFloorFilter === 'unset' && s.strategyFloors.length === 0) ||
                (heldFloorFilter !== 'unset' && s.strategyFloors.includes(heldFloorFilter));

            const matchMarket = matchesMarketFilter(s, heldMarketFilter);

            return matchCat && matchFloor && matchMarket;
        });
    }, [enrichedHeld, heldFilter, heldFloorFilter, heldMarketFilter]);

    const { primaryHeld, nonTargetHeld } = useMemo(
        () => splitHeldStocksForDisplay(filteredHeld),
        [filteredHeld]
    );

    const watchSummary = useMemo(() => {
        return {
            total: enrichedWatch.length,
            coreIn: enrichedWatch.filter((s) => s.lineStatus === 'core_in').length,
            probeIn: enrichedWatch.filter((s) => s.lineStatus === 'probe_in').length,
            near: enrichedWatch.filter((s) => s.lineStatus === 'core_near' || s.lineStatus === 'probe_near').length,
        };
    }, [enrichedWatch]);

    const filteredWatch = useMemo(() => {
        const arr = enrichedWatch.filter((s) => {
            const matchCat =
                watchFilter === 'all' ||
                (watchFilter === 'in' && (s.lineStatus === 'core_in' || s.lineStatus === 'probe_in')) ||
                (watchFilter === 'near' && (s.lineStatus === 'core_near' || s.lineStatus === 'probe_near')) ||
                (watchFilter === 'none' && s.lineStatus === 'no_zone');
            const matchFloor =
                watchFloorFilter === 'all' ||
                (watchFloorFilter === 'unset' && s.strategyFloors.length === 0) ||
                (watchFloorFilter !== 'unset' && s.strategyFloors.includes(watchFloorFilter));
            const matchMarket = matchesMarketFilter(s, watchMarketFilter);
            return matchCat && matchFloor && matchMarket;
        });

        const codeCmp = (a: EnrichedStock, b: EnrichedStock) =>
            String(a.symbol).localeCompare(String(b.symbol), 'ja', { numeric: true });

        arr.sort((a, b) => {
            if (watchSort === 'yield') return b.dividendYield - a.dividendYield || codeCmp(a, b);
            if (watchSort === 'coreYield')
                return (b.coreZone.yieldAtHigh ?? -1) - (a.coreZone.yieldAtHigh ?? -1) || codeCmp(a, b);
            if (watchSort === 'code') return codeCmp(a, b);
            const pa = LINE_PRIORITY[a.lineStatus] ?? 9;
            const pb = LINE_PRIORITY[b.lineStatus] ?? 9;
            if (pa !== pb) return pa - pb;
            const da = a.nearestLineDistancePct ?? Number.POSITIVE_INFINITY;
            const db = b.nearestLineDistancePct ?? Number.POSITIVE_INFINITY;
            if (da !== db) return da < db ? -1 : 1;
            return codeCmp(a, b);
        });
        return arr;
    }, [enrichedWatch, watchFilter, watchFloorFilter, watchMarketFilter, watchSort]);

    // 銘柄操作ハンドラ
    const updateListItem = async (
        sheetTarget: StockSheetTarget,
        stockId: string,
        updater: (item: StockItem) => StockItem
    ) => {
        const key =
            sheetTarget === 'held'
                ? 'heldStocks'
                : sheetTarget === 'watch'
                ? 'watchStocks'
                : 'recommendedStocks';
        const nextList = (portfolio[key] || []).map((item) => (item.id === stockId ? updater(item) : item));
        await onUpdatePortfolio({ ...portfolio, [key]: nextList });
    };

    const handleSaveEdit = async (
        stockId: string,
        sheetTarget: StockSheetTarget,
        fields: {
            name: string;
            sector: string;
            purchaseDate?: string;
            exitPrice: number | null;
            dividend: number;
            memo: string;
            probeLow: number | null;
            probeHigh: number | null;
            coreLow: number | null;
            coreHigh: number | null;
            strategyFloors: StrategyFloor[];
        }
    ) => {
        const probe = normalizeZoneRange(fields.probeLow, fields.probeHigh);
        const core = normalizeZoneRange(fields.coreLow, fields.coreHigh);
        await updateListItem(sheetTarget, stockId, (item) => ({
            ...item,
            name: fields.name,
            sector: fields.sector,
            purchaseDate: fields.purchaseDate !== undefined ? fields.purchaseDate : item.purchaseDate,
            exitPrice: fields.exitPrice,
            dividend: fields.dividend,
            memo: fields.memo,
            probeLow: probe.low,
            probeHigh: probe.high,
            coreLow: core.low,
            coreHigh: core.high,
            strategyFloors: fields.strategyFloors,
        }));
        showToast('✅ 銘柄情報とラインを保存しました');
    };

    const handleQuickSaveFloors = async (
        stockId: string,
        sheetTarget: StockSheetTarget,
        floors: StrategyFloor[]
    ) => {
        await updateListItem(sheetTarget, stockId, (item) => ({
            ...item,
            strategyFloors: parseStrategyFloors(floors),
        }));
        showToast('🏢 3階建ての役割を更新しました');
    };

    const handleSaveMemo = async (stockId: string, sheetTarget: StockSheetTarget, memo: string) => {
        await updateListItem(sheetTarget, stockId, (item) => ({ ...item, memo }));
        showToast('✅ メモを保存しました');
    };

    const handleToggleTarget = async (stockId: string, nextVal: boolean) => {
        await updateListItem('held', stockId, (item) => ({ ...item, isTarget: nextVal }));
        showToast(nextVal ? '🎯 買い増し対象をONにしました' : '⚪ 買い増し対象をOFFにしました');
    };

    const handleDelete = async (stockId: string, sheetTarget: StockSheetTarget) => {
        const key =
            sheetTarget === 'held'
                ? 'heldStocks'
                : sheetTarget === 'watch'
                ? 'watchStocks'
                : 'recommendedStocks';
        const nextList = (portfolio[key] || []).filter((item) => item.id !== stockId);
        await onUpdatePortfolio({ ...portfolio, [key]: nextList });
        showToast('🗑️ 削除しました');
    };

    const handlePromote1F = async (stockId: string) => {
        await updateListItem('held', stockId, (item) => {
            const next = parseStrategyFloors(
                item.strategyFloors.filter((f) => f !== '2F').concat(['1F'])
            );
            return { ...item, strategyFloors: next };
        });
        showToast('🏛️ 1階（永久保有）へ昇格しました！');
    };

    const handleMoveRecommendedToWatch = async (stockId: string) => {
        const target = (portfolio.recommendedStocks || []).find((s) => s.id === stockId);
        if (!target) return;
        const alreadyWatch = (portfolio.watchStocks || []).some(
            (w) => canonicalSymbolKey(w.symbol) === canonicalSymbolKey(target.symbol)
        );
        if (
            alreadyWatch &&
            !confirm(`「${target.name}（${target.symbol}）」はすでに購入検討にあります。重複して追加しますか？`)
        ) {
            return;
        }
        const moved: StockItem = {
            ...target,
            id: generateStockId(target.symbol, 'watch'),
            sheetTarget: 'watch',
            account: target.account || '購入検討中',
        };
        await onUpdatePortfolio({
            ...portfolio,
            watchStocks: [...(portfolio.watchStocks || []), moved],
            recommendedStocks: (portfolio.recommendedStocks || []).filter((s) => s.id !== stockId),
        });
        showToast(`🎯 「${target.name}」を購入検討リストへ移しました！`);
    };

    // 購入検討フォーム：銘柄確認
    const handleLookupCode = async () => {
        const norm = normalizeSymbolInput(addCode, addMarket);
        if (!norm.isValid || !norm.cleanSymbol) {
            setAddErr('国内証券コード（例: 8306 / 130A）または米国株ティッカー（例: AAPL / VYM / BRK.B）を入力してください');
            return;
        }
        setAddErr('');
        setAddMarket(norm.market === 'US' ? 'US' : 'JP');
        setLookupLoading(true);
        try {
            const res = await fetch('/api/stocks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'lookup', code: norm.cleanSymbol, hint: addMarket }),
            });
            const data = await res.json();
            setLookupResult(data);
            if (data.found) {
                setAddMarket(data.isUS ? 'US' : 'JP');
                if (!addName.trim() && data.name) setAddName(data.name);
                if (data.symbol) setAddCode(data.symbol);
            }
        } catch {
            setLookupResult({
                found: false,
                symbol: norm.cleanSymbol,
                isUS: norm.isUS,
                name: '',
                currentPrice: 0,
                week52High: 0,
                week52Low: 0,
                priceChange: 0,
                priceChangePercent: 0,
                error: '株価の取得中に通信エラーが発生しました。',
            });
        } finally {
            setLookupLoading(false);
        }
    };

    const handleAddWatchSubmit = async () => {
        const norm = normalizeSymbolInput(addCode, addMarket);
        if (!norm.isValid || !norm.cleanSymbol) {
            return setAddErr('国内証券コード（例: 8306 / 130A）または米国株ティッカー（例: AAPL / VYM / BRK.B）を入力してください');
        }
        const checkNum = (raw: string, label: string, allowZero: boolean) => {
            const n = parseOptionalNumber(raw);
            if (raw.trim() !== '' && n === null) return { ok: false as const, err: `「${label}」は数字で入力してください` };
            if (n !== null && n < 0) return { ok: false as const, err: `「${label}」には0以上の数字を入力してください` };
            if (!allowZero && n === 0) return { ok: true as const, val: null };
            return { ok: true as const, val: n };
        };
        const rPl = checkNum(addPl, '打診買いラインの下限', false);
        if (!rPl.ok) return setAddErr(rPl.err);
        const rPh = checkNum(addPh, '打診買いラインの上限', false);
        if (!rPh.ok) return setAddErr(rPh.err);
        const rCl = checkNum(addCl, '本命ラインの下限', false);
        if (!rCl.ok) return setAddErr(rCl.err);
        const rCh = checkNum(addCh, '本命ラインの上限', false);
        if (!rCh.ok) return setAddErr(rCh.err);
        const rDiv = checkNum(addDiv, '1株年間配当', true);
        if (!rDiv.ok) return setAddErr(rDiv.err);
        const rExit = checkNum(addExit, '撤退金額', false);
        if (!rExit.ok) return setAddErr(rExit.err);

        const dup = (portfolio.watchStocks || []).find(
            (s) => canonicalSymbolKey(s.symbol) === canonicalSymbolKey(norm.cleanSymbol)
        );
        if (dup && !confirm(`「${dup.name}（${dup.symbol}）」はすでに購入検討リストにあります。それでも追加しますか？`)) {
            return;
        }

        const matchedLookup =
            lookupResult && lookupResult.found && canonicalSymbolKey(lookupResult.symbol) === canonicalSymbolKey(norm.cleanSymbol)
                ? lookupResult
                : null;
        const resolvedName = addName.trim() || matchedLookup?.name || norm.cleanSymbol;
        const probe = normalizeZoneRange(rPl.val, rPh.val);
        const core = normalizeZoneRange(rCl.val, rCh.val);

        const newItem: StockItem = {
            id: generateStockId(norm.cleanSymbol, 'watch'),
            sheetTarget: 'watch',
            type: norm.stockType,
            symbol: norm.cleanSymbol,
            isUS: norm.isUS,
            currency: norm.isUS ? 'USD' : 'JPY',
            name: resolvedName,
            account: addAccount.trim() || '購入検討中',
            shares: 0,
            sharesUnit: '株',
            avgPrice: 0,
            priceUnit: norm.priceUnit,
            dividend: rDiv.val ?? 0,
            isTarget: false,
            memo: addMemo.trim(),
            probeLow: probe.low,
            probeHigh: probe.high,
            coreLow: core.low,
            coreHigh: core.high,
            strategyFloors: parseStrategyFloors(addFloors),
            sector: addSector.trim(),
            purchaseDate: '',
            exitPrice: rExit.val,
        };

        setAddingWatch(true);
        setAddErr('');
        try {
            await onUpdatePortfolio({
                ...portfolio,
                watchStocks: [...(portfolio.watchStocks || []), newItem],
            });
            setAddCode('');
            setAddName('');
            setAddAccount('');
            setAddSector('');
            setAddExit('');
            setAddFloors([]);
            setAddPl('');
            setAddPh('');
            setAddCl('');
            setAddCh('');
            setAddDiv('');
            setAddMemo('');
            setLookupResult(null);
            setShowAddWatch(false);
            showToast(`✅ 「${resolvedName}」を購入検討に追加しました！`);
            onRefreshQuotes(false);
        } finally {
            setAddingWatch(false);
        }
    };

    const addIsUS = addMarket === 'US';
    const addUnitLabel = addIsUS ? 'USD・$' : '円';
    const addDivNum = parseOptionalNumber(addDiv) ?? 0;
    const addLookupPrice = lookupResult?.found ? lookupResult.currentPrice : 0;
    const addPEff = parseOptionalPrice(addPh) ?? parseOptionalPrice(addPl);
    const addCEff = parseOptionalPrice(addCh) ?? parseOptionalPrice(addCl);
    const hasActiveHeldFilters =
        heldFilter !== 'all' || heldFloorFilter !== 'all' || heldMarketFilter !== 'all';
    const hasActiveWatchFilters =
        watchFilter !== 'all' || watchFloorFilter !== 'all' || watchMarketFilter !== 'all';

    const resetHeldFilters = () => {
        setHeldFilter('all');
        setHeldFloorFilter('all');
        setHeldMarketFilter('all');
    };

    const resetWatchFilters = () => {
        setWatchFilter('all');
        setWatchFloorFilter('all');
        setWatchMarketFilter('all');
    };

    const renderHeldCard = (s: EnrichedStock) => (
        <StockCard
            key={s.id}
            stock={s}
            onSaveEdit={handleSaveEdit}
            onQuickSaveFloors={handleQuickSaveFloors}
            onSaveMemo={handleSaveMemo}
            onToggleTarget={handleToggleTarget}
            onDelete={handleDelete}
            onOpenBuyModal={(target, stockId) =>
                setTradeModal({
                    open: true,
                    mode: 'existing',
                    selectedKey: `${target}:${stockId}`,
                })
            }
            onOpenSellModal={(stockId, presetShares) =>
                setTradeModal({
                    open: true,
                    mode: 'sell',
                    selectedKey: `held:${stockId}`,
                    presetShares,
                })
            }
            onPromote1F={handlePromote1F}
        />
    );

    return (
        <div className="bg-[#0b0f19] text-slate-100 rounded-3xl p-3 sm:p-5 flex flex-col gap-4 shadow-xl border border-slate-800/90">
            {/* トースト */}
            {toastMsg && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-[92vw] px-4 py-2.5 rounded-xl bg-slate-900/95 border border-teal-500/50 text-teal-100 text-xs font-semibold shadow-2xl text-center">
                    {toastMsg}
                </div>
            )}

            {/* ヘッダー */}
            <header className="card-glass rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-lg">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-xl shadow-md flex-shrink-0">
                        🏢
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="font-bold text-base sm:text-lg text-white">3階建て 株管理（Finance）</h2>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/35 font-semibold">
                                🇯🇵 日本株・🇺🇸 米国株
                            </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-0.5">
                            <p className="text-xs text-slate-400">最終更新: {quotesUpdatedAt || '--:--'}</p>
                            {rate > 0 && (
                                <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                        isFxFallback
                                            ? 'bg-amber-500/20 text-amber-200 border border-amber-500/50'
                                            : 'bg-sky-500/15 text-sky-200 border border-sky-500/35'
                                    }`}
                                >
                                    {isFxFallback
                                        ? `⚠️ 為替仮レート $1 = ¥${rate.toFixed(2)}`
                                        : `🇺🇸 $1 = ¥${rate.toFixed(2)}`}
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end flex-wrap">
                    <button
                        type="button"
                        disabled={quotesLoading}
                        onClick={() => onRefreshQuotes(true)}
                        className="bg-slate-800 hover:bg-slate-700 text-indigo-300 hover:text-white border border-slate-700 font-semibold text-xs px-3 py-2 rounded-xl transition flex items-center gap-1 shadow-sm disabled:opacity-60"
                    >
                        <span className={quotesLoading ? 'inline-block animate-spin' : ''}>🔄</span>
                        <span>{quotesLoading ? '更新中' : '株価更新'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setDividendModalOpen(true)}
                        className="bg-emerald-600/30 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 font-semibold text-xs px-3 py-2 rounded-xl transition flex items-center gap-1 shadow-sm"
                    >
                        <span>💰</span>
                        <span>＋ 配当金を記録</span>
                    </button>

                    <button
                        type="button"
                        onClick={() =>
                            setTradeModal({
                                open: true,
                                mode: 'existing',
                                selectedKey: '',
                            })
                        }
                        className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition flex items-center gap-1 shadow-md"
                    >
                        <span>💼</span>
                        <span>＋ 取引を登録</span>
                    </button>
                </div>
            </header>

            {/* 総評価額＆統合予算サマリー */}
            <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 shadow-lg border-indigo-500/30">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-baseline gap-2">
                    <div>
                        <div className="text-xs text-slate-400">個別株の総評価額（日本株＋米国株円換算）</div>
                        <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight mt-0.5 tabular-nums">
                            {formatJpy(totals.valuation)}
                        </div>
                    </div>
                    <div className="flex gap-5 sm:text-right">
                        <div>
                            <div className="text-xs text-slate-400">通算評価損益</div>
                            <div
                                className={`text-base sm:text-lg font-extrabold mt-0.5 tabular-nums ${
                                    totals.profit > 0
                                        ? 'text-emerald-400'
                                        : totals.profit < 0
                                        ? 'text-rose-400'
                                        : 'text-slate-300'
                                }`}
                            >
                                {totals.profit >= 0 ? '+' : ''}
                                {formatJpy(totals.profit)} ({totals.profit >= 0 ? '+' : ''}
                                {totals.profitRate}%)
                            </div>
                        </div>
                        <div>
                            <div className="text-xs text-slate-400">予想年間配当</div>
                            <div className="text-base sm:text-lg font-extrabold text-emerald-300 mt-0.5 tabular-nums">
                                {formatJpy(totals.annualDividend)}/年
                            </div>
                        </div>
                    </div>
                </div>

                {/* 統一予算表示（財布アプリと完全連動） */}
                <div className="pt-3 border-t border-slate-800/80 rounded-xl bg-slate-950/70 p-3.5 border border-indigo-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <div className="text-xs text-indigo-300 font-semibold flex items-center gap-1.5">
                            <span>👛</span> いま個別株に使える金額（財布アプリ連動）
                        </div>
                        <div
                            className={`text-2xl sm:text-3xl font-extrabold mt-0.5 tabular-nums ${
                                availableForStock < 0 ? 'text-rose-400' : 'text-white'
                            }`}
                        >
                            {formatJpy(availableForStock)}
                        </div>
                    </div>
                    <div className="flex flex-col sm:items-end gap-1 text-xs text-slate-300 tabular-nums">
                        <div>
                            投資待機資金 合計: <strong className="text-white">{formatJpy(investCash)}</strong>
                        </div>
                        <div className="text-[11px] text-slate-400">
                            {nisaReserved > 0 ? (
                                <span className="text-amber-300 font-semibold">
                                    ※ 今月のNISA積立予約 {formatJpy(nisaReserved)} を自動でよけています
                                </span>
                            ) : (
                                <span>※ 今月のNISA積立予約: ¥0（実行済みまたは設定なし）</span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* 4タブナビゲーション */}
            <nav className="grid grid-cols-4 gap-1.5 bg-slate-950/90 p-1.5 rounded-2xl border border-slate-800">
                <button
                    type="button"
                    onClick={() => setActiveTab('held')}
                    className={`relative py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 ${
                        activeTab === 'held'
                            ? 'bg-indigo-600 text-white shadow'
                            : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                    <span>📈</span>
                    <span className="truncate">保有株 ({enrichedHeld.length})</span>
                    {heldHitCount > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">
                            {heldHitCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('watch')}
                    className={`relative py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 ${
                        activeTab === 'watch'
                            ? 'bg-teal-600 text-white shadow'
                            : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                    <span>🎯</span>
                    <span className="truncate">検討 ({enrichedWatch.length})</span>
                    {watchHitCount > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">
                            {watchHitCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('recommended')}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 ${
                        activeTab === 'recommended'
                            ? 'bg-amber-500 text-slate-950 shadow'
                            : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                    <span>✨</span>
                    <span className="truncate">おすすめ ({enrichedRecommended.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('sync')}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 ${
                        activeTab === 'sync'
                            ? 'bg-slate-700 text-white shadow'
                            : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                    <span>🔗</span>
                    <span className="truncate">連携・管理</span>
                </button>
            </nav>

            {/* TAB 1: 保有株 */}
            {activeTab === 'held' && (
                <section className="flex flex-col gap-4">
                    <BalanceBoard
                        stocks={enrichedHeld}
                        currentFloorFilter={heldFloorFilter}
                        onSelectFloor={(f) =>
                            setHeldFloorFilter((prev) => (prev === f && f !== 'all' ? 'all' : f))
                        }
                    />

                    {/* 絞り込み */}
                    <div className="card-glass rounded-2xl p-3 flex flex-col gap-2.5 bg-slate-950/60 border-slate-800">
                        <div className="flex gap-1.5 flex-wrap text-xs">
                            {(
                                [
                                    { id: 'all', label: 'すべて表示' },
                                    { id: 'line', label: '🎯 ライン内・接近' },
                                    { id: 'exit', label: '🚨 撤退金額到達' },
                                    { id: 'floor2', label: '🔔 2階出口・3年見直し' },
                                    { id: 'off', label: '⚪ 買い増し対象OFF' },
                                ] as Array<{ id: HeldFilter; label: string }>
                            ).map((f) => (
                                <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setHeldFilter(f.id)}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                        heldFilter === f.id
                                            ? 'bg-indigo-600 text-white font-semibold'
                                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                    }`}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="text-[11px] text-slate-400 font-semibold mr-0.5">🏢 階層:</span>
                                {(
                                    [
                                        { id: 'all', label: '全階層' },
                                        { id: '1F', label: '🏛️ 1階' },
                                        { id: '2F', label: '🚀 2階' },
                                        { id: '3F', label: '🎁 3階' },
                                        { id: 'unset', label: '未設定' },
                                    ] as Array<{ id: FloorFilterValue; label: string }>
                                ).map((b) => (
                                    <button
                                        key={b.id}
                                        type="button"
                                        onClick={() => setHeldFloorFilter(b.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                            heldFloorFilter === b.id
                                                ? 'bg-indigo-600 text-white font-semibold'
                                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                    >
                                        {b.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="text-[11px] text-slate-400 font-semibold mr-0.5">🌐 区分:</span>
                                {(
                                    [
                                        { id: 'all', label: 'すべて' },
                                        { id: 'jp', label: '🇯🇵 国内株' },
                                        { id: 'foreign', label: '🌎 国外株（米国株）' },
                                    ] as Array<{ id: MarketFilter; label: string }>
                                ).map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => setHeldMarketFilter(m.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                            heldMarketFilter === m.id
                                                ? 'bg-indigo-600 text-white font-semibold'
                                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                    {filteredHeld.length}件を表示
                                </span>
                                {hasActiveHeldFilters && (
                                    <button
                                        type="button"
                                        onClick={resetHeldFilters}
                                        className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-indigo-500/40 text-[11px] font-semibold transition"
                                    >
                                        絞り込みを解除
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {enrichedHeld.length === 0 ? (
                        <div className="card-glass rounded-xl p-6 text-center text-slate-400 text-xs leading-relaxed space-y-2">
                            <p>保有中の銘柄がまだありません。</p>
                            <p>
                                スプレッドシートをお引越しする場合は「🔗 連携・管理」タブからワンボタンで取り込めます！
                            </p>
                            <button
                                type="button"
                                onClick={() => setActiveTab('sync')}
                                className="mt-1 inline-block px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                            >
                                🔗 スプレッドシートから取り込む
                            </button>
                        </div>
                    ) : filteredHeld.length === 0 ? (
                        <div className="card-glass rounded-xl p-6 text-center text-slate-400 text-xs">
                            選択した条件に合う保有銘柄がありません。
                            <br />
                            <button
                                type="button"
                                onClick={resetHeldFilters}
                                className="mt-2 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
                            >
                                絞り込みを解除
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {primaryHeld.map(renderHeldCard)}

                            {nonTargetHeld.length > 0 && (
                                <div className="border-t border-dashed border-slate-700/80 pt-4 mt-1 flex flex-col gap-3">
                                    <div className="rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5">
                                        <div className="text-xs font-bold text-slate-200">
                                            ⚪ 買い増し対象外の保有株（{nonTargetHeld.length}銘柄）
                                        </div>
                                        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                                            買い増し対象がOFFの銘柄です（撤退目安や2階の見直しサインが出た場合は自動で上部に移動します）
                                        </p>
                                    </div>
                                    <div className="flex flex-col gap-3 opacity-90">
                                        {nonTargetHeld.map(renderHeldCard)}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* TAB 2: 購入検討 */}
            {activeTab === 'watch' && (
                <section className="flex flex-col gap-4">
                    <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 shadow-lg border-teal-500/30">
                        <div className="flex flex-wrap justify-between items-start gap-2.5">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="text-lg">🎯</span>
                                    <h2 className="font-bold text-base text-white">購入検討銘柄</h2>
                                </div>
                                <p className="text-xs text-slate-400 mt-1">
                                    これから買いたい銘柄{' '}
                                    <strong className="text-white text-sm tabular-nums">{watchSummary.total}</strong> 件
                                </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setShowAddWatch((p) => !p)}
                                    className="bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs px-3 py-2 rounded-xl transition flex items-center gap-1 shadow-md"
                                >
                                    <span>＋</span>
                                    <span>追加</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={quotesLoading}
                                    onClick={() => onRefreshQuotes(true)}
                                    className="bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/40 font-semibold text-xs px-3 py-2 rounded-xl transition flex items-center gap-1 disabled:opacity-60"
                                >
                                    <span>🔄</span>
                                    <span>価格更新</span>
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={() => setWatchFilter('in')}
                                className="text-left rounded-xl p-2.5 bg-rose-950/30 border border-rose-500/40 hover:border-rose-400 transition"
                            >
                                <div className="text-[11px] text-rose-200 font-semibold">🔥 本命ライン内</div>
                                <div className="flex items-baseline gap-1 mt-0.5">
                                    <span className="text-xl font-extrabold text-rose-300 tabular-nums">
                                        {watchSummary.coreIn}
                                    </span>
                                    <span className="text-[11px] text-slate-400">銘柄</span>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={() => setWatchFilter('in')}
                                className="text-left rounded-xl p-2.5 bg-teal-950/30 border border-teal-500/40 hover:border-teal-400 transition"
                            >
                                <div className="text-[11px] text-teal-200 font-semibold">✅ 打診買いライン内</div>
                                <div className="flex items-baseline gap-1 mt-0.5">
                                    <span className="text-xl font-extrabold text-teal-300 tabular-nums">
                                        {watchSummary.probeIn}
                                    </span>
                                    <span className="text-[11px] text-slate-400">銘柄</span>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={() => setWatchFilter('near')}
                                className="text-left rounded-xl p-2.5 bg-amber-950/25 border border-amber-500/40 hover:border-amber-400 transition"
                            >
                                <div className="text-[11px] text-amber-200 font-semibold">👀 接近（5%以内）</div>
                                <div className="flex items-baseline gap-1 mt-0.5">
                                    <span className="text-xl font-extrabold text-amber-300 tabular-nums">
                                        {watchSummary.near}
                                    </span>
                                    <span className="text-[11px] text-slate-400">銘柄</span>
                                </div>
                            </button>
                        </div>
                    </div>

                    {!showAddWatch ? (
                        <button
                            type="button"
                            onClick={() => setShowAddWatch(true)}
                            className="w-full rounded-2xl border border-teal-500/50 bg-gradient-to-r from-teal-950/60 to-slate-900/85 hover:from-teal-900/60 hover:to-slate-800/85 py-3.5 px-4 text-sm font-bold text-teal-200 hover:text-white transition shadow-md flex items-center justify-center gap-2"
                        >
                            <span>🌱</span>
                            <span>＋ 購入検討銘柄を追加</span>
                        </button>
                    ) : (
                        <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3 text-xs border-teal-500/40 shadow-lg">
                            <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                                <h3 className="font-bold text-sm text-white">🌱 購入検討銘柄を追加（日本株／米国株）</h3>
                                <button
                                    type="button"
                                    onClick={() => setShowAddWatch(false)}
                                    className="text-slate-400 hover:text-white text-lg leading-none"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
                                <button
                                    type="button"
                                    onClick={() => setAddMarket('JP')}
                                    className={`py-1.5 text-xs rounded-lg transition ${
                                        !addIsUS
                                            ? 'font-bold bg-teal-600 text-white'
                                            : 'font-medium text-slate-400 hover:text-white'
                                    }`}
                                >
                                    🇯🇵 国内株式（円）
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAddMarket('US')}
                                    className={`py-1.5 text-xs rounded-lg transition ${
                                        addIsUS
                                            ? 'font-bold bg-sky-600 text-white'
                                            : 'font-medium text-slate-400 hover:text-white'
                                    }`}
                                >
                                    🇺🇸 米国株式（USD）
                                </button>
                            </div>

                            <div>
                                <label className="block text-slate-400 mb-1">
                                    {addIsUS ? '米国株ティッカー（例: AAPL / VYM）' : '証券コード（4文字・例: 8306 / 130A）'}{' '}
                                    <span className="text-rose-400">*</span>
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={addCode}
                                        onChange={(e) => {
                                            setAddCode(e.target.value);
                                            const n = normalizeSymbolInput(e.target.value, addMarket);
                                            if (n.isValid && n.market !== 'UNKNOWN') setAddMarket(n.market);
                                        }}
                                        placeholder="例: 8306 / 130A / AAPL / VYM"
                                        className="w-full min-w-0 bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm uppercase outline-none focus:border-teal-500 tabular-nums"
                                    />
                                    <button
                                        type="button"
                                        disabled={lookupLoading}
                                        onClick={handleLookupCode}
                                        className="flex-shrink-0 bg-teal-600 hover:bg-teal-500 text-white font-bold px-3 rounded-xl transition disabled:opacity-50"
                                    >
                                        {lookupLoading ? '確認中…' : '銘柄を確認'}
                                    </button>
                                </div>
                            </div>

                            {lookupResult && (
                                <div
                                    className={`rounded-xl border p-3 flex flex-col gap-1 ${
                                        lookupResult.found
                                            ? 'border-teal-500/40 bg-teal-950/30'
                                            : 'border-amber-500/40 bg-amber-950/25'
                                    }`}
                                >
                                    {lookupResult.found ? (
                                        <>
                                            <div className="font-bold text-teal-100 text-sm">
                                                ✅ {lookupResult.name || lookupResult.symbol}（{lookupResult.symbol}）
                                            </div>
                                            <div className="flex items-baseline gap-2 flex-wrap tabular-nums">
                                                <span className="text-slate-400">現在株価</span>
                                                <span className="text-lg font-extrabold text-white">
                                                    {formatNativePrice(lookupResult.currentPrice, lookupResult.isUS)}
                                                </span>
                                                <span className="text-slate-300">
                                                    （1年安値 {formatNativePrice(lookupResult.week52Low, lookupResult.isUS)} 〜 高値{' '}
                                                    {formatNativePrice(lookupResult.week52High, lookupResult.isUS)}）
                                                </span>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="text-amber-200">
                                            🔍 {lookupResult.error || '見つかりませんでした。銘柄名を手入力してそのまま登録できます。'}
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-slate-400 mb-1">表示名（銘柄名）</label>
                                    <input
                                        type="text"
                                        value={addName}
                                        onChange={(e) => setAddName(e.target.value)}
                                        placeholder="例: 三菱UFJフィナンシャル・グループ"
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-slate-400 mb-1">予定口座（任意）</label>
                                    <input
                                        type="text"
                                        value={addAccount}
                                        onChange={(e) => setAddAccount(e.target.value)}
                                        placeholder="例: NISA成長投資枠"
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-slate-400 mb-1">業種（任意）</label>
                                    <input
                                        type="text"
                                        list="finance-sector-options-add"
                                        value={addSector}
                                        onChange={(e) => setAddSector(e.target.value)}
                                        placeholder="例: 銀行業"
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-slate-400 mb-1">撤退金額（{addUnitLabel}・任意）</label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addExit}
                                        onChange={(e) => setAddExit(e.target.value)}
                                        placeholder="例: 1,400"
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-rose-500 tabular-nums"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-slate-300 font-semibold mb-1.5">
                                    🏢 3階建て戦略の役割（複数選択OK・任意）
                                </label>
                                <FloorSelector value={addFloors} onChange={setAddFloors} />
                            </div>

                            <div className="rounded-xl border border-teal-500/40 bg-teal-950/20 p-2.5 flex flex-col gap-1.5">
                                <div className="font-bold text-teal-300 flex items-center gap-1.5">
                                    <span className="dot-probe" />
                                    打診買いライン
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addPl}
                                        onChange={(e) => setAddPl(e.target.value)}
                                        placeholder={`下限（${addUnitLabel}）`}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500 tabular-nums"
                                    />
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addPh}
                                        onChange={(e) => setAddPh(e.target.value)}
                                        placeholder={`上限（${addUnitLabel}）`}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500 tabular-nums"
                                    />
                                </div>
                            </div>

                            <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-2.5 flex flex-col gap-1.5">
                                <div className="font-bold text-rose-300 flex items-center gap-1.5">
                                    <span className="dot-core" />
                                    本命ライン
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addCl}
                                        onChange={(e) => setAddCl(e.target.value)}
                                        placeholder={`下限（${addUnitLabel}）`}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-rose-500 tabular-nums"
                                    />
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addCh}
                                        onChange={(e) => setAddCh(e.target.value)}
                                        placeholder={`上限（${addUnitLabel}）`}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-rose-500 tabular-nums"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-slate-400 mb-1">
                                        1株あたりの年間配当（{addUnitLabel}・任意）
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={addDiv}
                                        onChange={(e) => setAddDiv(e.target.value)}
                                        placeholder={addIsUS ? '例: 3.48' : '例: 64'}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500 tabular-nums"
                                    />
                                </div>
                                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5 text-[11px] leading-relaxed flex flex-col justify-center">
                                    {addDivNum > 0 ? (
                                        <>
                                            <div className="text-slate-300">
                                                今の株価:{' '}
                                                <strong className="text-white">
                                                    {addLookupPrice > 0 ? `${((addDivNum / addLookupPrice) * 100).toFixed(2)}%` : '—'}
                                                </strong>
                                            </div>
                                            <div className="text-teal-300">
                                                打診買い上限:{' '}
                                                <strong>{addPEff ? `${((addDivNum / addPEff) * 100).toFixed(2)}%` : '—'}</strong>
                                            </div>
                                            <div className="text-rose-300">
                                                本命上限:{' '}
                                                <strong>{addCEff ? `${((addDivNum / addCEff) * 100).toFixed(2)}%` : '—'}</strong>
                                            </div>
                                        </>
                                    ) : (
                                        <span className="text-slate-500">💡 配当を入れると利回りが計算されます</span>
                                    )}
                                </div>
                            </div>

                            {lookupResult?.found && lookupResult.currentPrice > 0 && (
                                <div className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 pb-2.5 pt-1.5">
                                    <div className="text-[11px] text-slate-400 mb-1">📊 入力中のライン位置</div>
                                    <ZoneBar
                                        isUS={lookupResult.isUS}
                                        isPriceError={false}
                                        currentPrice={lookupResult.currentPrice}
                                        week52Low={lookupResult.week52Low}
                                        week52High={lookupResult.week52High}
                                        probeZone={{
                                            low: parseOptionalPrice(addPl),
                                            high: parseOptionalPrice(addPh),
                                            effLow: parseOptionalPrice(addPl) ?? parseOptionalPrice(addPh),
                                            effHigh: parseOptionalPrice(addPh) ?? parseOptionalPrice(addPl),
                                            status: 'no_zone',
                                            distancePct: null,
                                            yieldAtHigh: null,
                                            yieldAtLow: null,
                                        }}
                                        coreZone={{
                                            low: parseOptionalPrice(addCl),
                                            high: parseOptionalPrice(addCh),
                                            effLow: parseOptionalPrice(addCl) ?? parseOptionalPrice(addCh),
                                            effHigh: parseOptionalPrice(addCh) ?? parseOptionalPrice(addCl),
                                            status: 'no_zone',
                                            distancePct: null,
                                            yieldAtHigh: null,
                                            yieldAtLow: null,
                                        }}
                                    />
                                </div>
                            )}

                            <div>
                                <label className="block text-slate-400 mb-1">メモ（任意）</label>
                                <textarea
                                    rows={2}
                                    value={addMemo}
                                    onChange={(e) => setAddMemo(e.target.value)}
                                    placeholder="例: 利回り3.5%を超えたら買う。"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500"
                                />
                            </div>

                            {addErr && <p className="text-rose-300 font-semibold">⚠️ {addErr}</p>}

                            <div className="flex gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={addingWatch}
                                    onClick={handleAddWatchSubmit}
                                    className="flex-1 bg-teal-600 hover:bg-teal-500 text-white font-bold py-3 rounded-xl transition shadow-md disabled:opacity-50"
                                >
                                    {addingWatch ? '追加中…' : '購入検討へ追加する'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowAddWatch(false)}
                                    className="px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-semibold py-3 rounded-xl transition"
                                >
                                    閉じる
                                </button>
                            </div>

                            <datalist id="finance-sector-options-add">
                                {SECTOR_OPTIONS.map((sec) => (
                                    <option key={sec} value={sec} />
                                ))}
                            </datalist>
                        </div>
                    )}

                    {/* 絞り込み・並び順 */}
                    <div className="card-glass rounded-2xl p-3 flex flex-col gap-2 bg-slate-950/60 border-slate-800">
                        <div className="flex flex-wrap justify-between items-center gap-2">
                            <div className="flex gap-1.5 flex-wrap text-xs">
                                {(
                                    [
                                        { id: 'all', label: 'すべて' },
                                        { id: 'in', label: '🔥 ライン内' },
                                        { id: 'near', label: '👀 接近（5%以内）' },
                                        { id: 'none', label: 'ライン未設定' },
                                    ] as Array<{ id: WatchFilter; label: string }>
                                ).map((f) => (
                                    <button
                                        key={f.id}
                                        type="button"
                                        onClick={() => setWatchFilter(f.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                            watchFilter === f.id
                                                ? 'bg-teal-500 text-slate-950 font-bold'
                                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                            <label className="flex items-center gap-1.5 text-xs text-slate-400">
                                並び順
                                <select
                                    value={watchSort}
                                    onChange={(e) => setWatchSort(e.target.value as WatchSort)}
                                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-teal-500"
                                >
                                    <option value="near">ラインに近い順</option>
                                    <option value="yield">現在利回り順</option>
                                    <option value="coreYield">本命ライン利回り順</option>
                                    <option value="code">コード順</option>
                                </select>
                            </label>
                        </div>

                        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-800/60">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="text-[11px] text-slate-400 font-semibold mr-0.5">🏢 階層:</span>
                                {(
                                    [
                                        { id: 'all', label: '全階層' },
                                        { id: '1F', label: '🏛️ 1階' },
                                        { id: '2F', label: '🚀 2階' },
                                        { id: '3F', label: '🎁 3階' },
                                        { id: 'unset', label: '未設定' },
                                    ] as Array<{ id: FloorFilterValue; label: string }>
                                ).map((b) => (
                                    <button
                                        key={b.id}
                                        type="button"
                                        onClick={() => setWatchFloorFilter(b.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                            watchFloorFilter === b.id
                                                ? 'bg-teal-500 text-slate-950 font-bold'
                                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                    >
                                        {b.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-800/60">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="text-[11px] text-slate-400 font-semibold mr-0.5">🌐 区分:</span>
                                {(
                                    [
                                        { id: 'all', label: 'すべて' },
                                        { id: 'jp', label: '🇯🇵 国内株' },
                                        { id: 'foreign', label: '🌎 国外株（米国株）' },
                                    ] as Array<{ id: MarketFilter; label: string }>
                                ).map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => setWatchMarketFilter(m.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs transition ${
                                            watchMarketFilter === m.id
                                                ? 'bg-teal-500 text-slate-950 font-bold'
                                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                    {filteredWatch.length}件を表示
                                </span>
                                {hasActiveWatchFilters && (
                                    <button
                                        type="button"
                                        onClick={resetWatchFilters}
                                        className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/40 text-[11px] font-semibold transition"
                                    >
                                        絞り込みを解除
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {enrichedWatch.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 p-7 text-center text-xs text-slate-400 leading-relaxed">
                            表示できる購入検討銘柄がありません。
                            <br />
                            「＋ 購入検討銘柄を追加」や「🔗 連携・管理」から登録・取り込みができます。
                        </div>
                    ) : filteredWatch.length === 0 ? (
                        <div className="card-glass rounded-xl p-6 text-center text-slate-400 text-xs">
                            選択した条件に合う購入検討銘柄がありません。
                            <br />
                            <button
                                type="button"
                                onClick={resetWatchFilters}
                                className="mt-2 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold"
                            >
                                絞り込みを解除
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3.5">
                            {filteredWatch.map((s) => (
                                <StockCard
                                    key={s.id}
                                    stock={s}
                                    onSaveEdit={handleSaveEdit}
                                    onQuickSaveFloors={handleQuickSaveFloors}
                                    onSaveMemo={handleSaveMemo}
                                    onDelete={handleDelete}
                                    onOpenBuyModal={(target, stockId) =>
                                        setTradeModal({
                                            open: true,
                                            mode: 'existing',
                                            selectedKey: `${target}:${stockId}`,
                                        })
                                    }
                                    onOpenSellModal={() => {}}
                                />
                            ))}
                        </div>
                    )}
                </section>
            )}

            {/* TAB 3: おすすめ候補（シート4） */}
            {activeTab === 'recommended' && (
                <section className="flex flex-col gap-4">
                    <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-lg border-amber-500/30">
                        <div className="flex flex-wrap justify-between items-start gap-2.5">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="text-lg">✨</span>
                                    <h2 className="font-bold text-base text-white">
                                        おすすめ候補（シート4連動）
                                    </h2>
                                </div>
                                <p className="text-xs text-slate-400 mt-1">
                                    Geminiが見つけた候補銘柄 <strong className="text-white">{enrichedRecommended.length}</strong> 件
                                </p>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('sync')}
                                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-3 py-2 rounded-xl transition shadow"
                                >
                                    📥 シート4を取り込む
                                </button>
                                {enrichedRecommended.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            if (confirm('おすすめ候補の一覧をすべて空にしますか？')) {
                                                await onUpdatePortfolio({ ...portfolio, recommendedStocks: [] });
                                                showToast('おすすめ候補を空にしました');
                                            }
                                        }}
                                        className="bg-slate-800 hover:bg-slate-700 text-rose-300 border border-rose-500/40 font-semibold text-xs px-3 py-2 rounded-xl transition"
                                    >
                                        🗑️ 一覧を空にする
                                    </button>
                                )}
                            </div>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                            💡 スプレッドシートのシート4に入った候補をここで一覧表示できます。`/stock-investment-committee`
                            等で吟味して良さそうなものがあれば「🎯 購入検討へ移す」を押して検討リストに送れます。
                        </p>
                    </div>

                    {enrichedRecommended.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 p-7 text-center text-xs text-slate-400 leading-relaxed">
                            まだおすすめ候補が取り込まれていません。
                            <br />
                            「🔗 連携・管理」タブからシート4を取り込むとここに並びます。
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3.5">
                            {enrichedRecommended.map((s) => (
                                <StockCard
                                    key={s.id}
                                    stock={s}
                                    onSaveEdit={handleSaveEdit}
                                    onQuickSaveFloors={handleQuickSaveFloors}
                                    onSaveMemo={handleSaveMemo}
                                    onDelete={handleDelete}
                                    onOpenBuyModal={() => {}}
                                    onOpenSellModal={() => {}}
                                    onMoveRecommendedToWatch={handleMoveRecommendedToWatch}
                                />
                            ))}
                        </div>
                    )}
                </section>
            )}

            {/* TAB 4: 連携・管理 */}
            {activeTab === 'sync' && (
                <GasSyncPanel
                    gasConfig={portfolio.gasConfig || { webAppUrl: '', passphrase: '' }}
                    heldCount={enrichedHeld.length}
                    watchCount={enrichedWatch.length}
                    recommendedCount={enrichedRecommended.length}
                    onSaveConfig={async (cfg) => {
                        await onUpdatePortfolio({ ...portfolio, gasConfig: cfg });
                    }}
                    onSyncSheets={onSyncGas}
                    onPushSheets={onPushGas}
                />
            )}

            {/* 取引・配当モーダル */}
            <TradeModal
                state={tradeModal}
                heldStocks={enrichedHeld}
                watchStocks={enrichedWatch}
                usdJpy={rate}
                isFxFallback={isFxFallback}
                availableForStock={availableForStock}
                onClose={() => setTradeModal((prev) => ({ ...prev, open: false }))}
                onSubmitBuyExisting={async (params) => {
                    const msg = await onTradeBuyExisting(params);
                    showToast(msg);
                }}
                onSubmitSell={async (params) => {
                    const msg = await onTradeSell(params);
                    showToast(msg);
                }}
                onSubmitNew={async (params) => {
                    const msg = await onTradeNew(params);
                    showToast(msg);
                }}
            />

            <DividendModal
                open={dividendModalOpen}
                heldStocks={enrichedHeld}
                usdJpy={rate}
                dividendSettings={dividendSettings}
                onClose={() => setDividendModalOpen(false)}
                onSubmit={async (params) => {
                    const msg = await onRecordDividend(params);
                    showToast(msg);
                }}
            />
        </div>
    );
};
