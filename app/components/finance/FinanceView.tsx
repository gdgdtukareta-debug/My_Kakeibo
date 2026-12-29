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
    buildEnrichedStock,
    canonicalSymbolKey,
    formatJpy,
    generateStockId,
    matchesMarketFilter,
    normalizeSymbolInput,
    normalizeZoneRange,
    parseStrategyFloors,
    roundNum,
    sortHeldStocks,
} from '@/lib/financeUtils';
import { StockGroup, groupStocks } from '@/lib/stockDisplay';
import { Icon } from '../icons';
import { BUTTON_MAIN, BUTTON_SUB, Field, INPUT, TEXT_BUTTON } from '../ui';
import { AddWatchDialog } from './AddWatchDialog';
import { BalanceBoard, FloorFilterValue } from './BalanceBoard';
import { GasSyncPanel, SyncMergeMode } from './GasSyncPanel';
import { StockCard } from './StockCard';
import { StockEdit } from './StockEditDialog';
import { DividendModal, TradeModal, TradeModalState } from './TradeAndDividendModals';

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

const GROUP_TONES: Partial<Record<StockGroup['id'], string>> = {
    review: 'text-alert',
    buy: 'text-invest-strong',
    near: 'text-foreground',
};

type Options<T extends string> = ReadonlyArray<readonly [T, string]>;

const HELD_FILTERS: Options<HeldFilter> = [
    ['all', 'すべて'],
    ['line', '買い時・もうすぐ'],
    ['exit', '撤退の目安に到達'],
    ['floor2', '2階の見直し'],
    ['off', '買い増しの対象外'],
];
const WATCH_FILTERS: Options<WatchFilter> = [
    ['all', 'すべて'],
    ['in', '買い時'],
    ['near', 'もうすぐ買い時'],
    ['none', '値段が未設定'],
];
const WATCH_SORTS: Options<WatchSort> = [
    ['near', '買い時に近い順'],
    ['yield', 'いまの利回り順'],
    ['coreYield', '本命の利回り順'],
    ['code', 'コード順'],
];
const FLOOR_FILTERS: Options<FloorFilterValue> = [
    ['all', 'すべて'],
    ['1F', '1階 永久保有'],
    ['2F', '2階 成長回収'],
    ['3F', '3階 株主優待'],
    ['unset', '未設定'],
];
const MARKET_FILTERS: Options<MarketFilter> = [
    ['all', 'すべて'],
    ['jp', '日本株'],
    ['foreign', '外国株'],
];

function FilterSelect<T extends string>({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: Options<T>;
    value: T;
    onChange: (next: T) => void;
}) {
    return (
        <Field label={label}>
            <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value as T)}>
                {options.map(([id, name]) => (
                    <option key={id} value={id}>
                        {name}
                    </option>
                ))}
            </select>
        </Field>
    );
}

const Empty = ({ text, children }: { text: string; children?: React.ReactNode }) => (
    <div className="py-8 text-center">
        <p className="text-sm text-sub">{text}</p>
        {children && <div className="mt-4 flex flex-col items-center gap-2.5">{children}</div>}
    </div>
);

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

    const [isAddingWatch, setIsAddingWatch] = useState(false);
    const [showFilters, setShowFilters] = useState(false);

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

    const handleSaveEdit = async (stockId: string, sheetTarget: StockSheetTarget, fields: StockEdit) => {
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
        showToast('保存しました');
    };

    const handleToggleTarget = async (stockId: string, nextVal: boolean) => {
        await updateListItem('held', stockId, (item) => ({ ...item, isTarget: nextVal }));
        showToast(nextVal ? '買い増しの対象にしました' : '買い増しの対象から外しました');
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
        showToast('削除しました');
    };

    const handlePromote1F = async (stockId: string) => {
        await updateListItem('held', stockId, (item) => {
            const next = parseStrategyFloors(
                item.strategyFloors.filter((f) => f !== '2F').concat(['1F'])
            );
            return { ...item, strategyFloors: next };
        });
        showToast('1階（永久保有）に上げました');
    };

    const handleMoveRecommendedToWatch = async (stockId: string) => {
        const target = (portfolio.recommendedStocks || []).find((s) => s.id === stockId);
        if (!target) return;
        const alreadyWatch = (portfolio.watchStocks || []).some(
            (w) => canonicalSymbolKey(w.symbol) === canonicalSymbolKey(target.symbol)
        );
        if (
            alreadyWatch &&
            !confirm(`「${target.name}（${target.symbol}）」はすでに検討中です。それでも追加しますか？`)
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
        showToast(`「${target.name}」を検討に移しました`);
    };

    const handleAddWatch = async (item: StockItem) => {
        await onUpdatePortfolio({
            ...portfolio,
            watchStocks: [...(portfolio.watchStocks || []), item],
        });
        showToast(`「${item.name}」を検討に追加しました`);
        onRefreshQuotes(false);
    };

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

    const isWatchTab = activeTab === 'watch';
    const filters = isWatchTab
        ? { isActive: hasActiveWatchFilters, count: filteredWatch.length, reset: resetWatchFilters }
        : { isActive: hasActiveHeldFilters, count: filteredHeld.length, reset: resetHeldFilters };
    const hasUsStocks = [...enrichedHeld, ...enrichedWatch, ...enrichedRecommended].some((s) => s.isUS);

    const openTrade = (mode: TradeModalState['mode'], selectedKey = '', presetShares?: number) =>
        setTradeModal({ open: true, mode, selectedKey, presetShares });

    const renderStocks = (stocks: EnrichedStock[]) =>
        stocks.map((s) => (
            <StockCard
                key={s.id}
                stock={s}
                onSaveEdit={handleSaveEdit}
                onDelete={handleDelete}
                onBuy={(stock) => openTrade('existing', `${stock.sheetTarget}:${stock.id}`)}
                onSell={(stockId, presetShares) => openTrade('sell', `held:${stockId}`, presetShares)}
                onToggleTarget={handleToggleTarget}
                onPromote1F={handlePromote1F}
                onMoveToWatch={handleMoveRecommendedToWatch}
            />
        ));

    const renderGroups = (stocks: EnrichedStock[]) =>
        groupStocks(stocks).map((group) => (
            <section key={group.id} className="pt-5">
                <h3 className={`text-sm font-bold ${GROUP_TONES[group.id] ?? 'text-sub'}`}>
                    {group.title} {group.stocks.length}件
                </h3>
                {renderStocks(group.stocks)}
            </section>
        ));

    const noMatch = (
        <Empty text="条件に合う銘柄がありません">
            <button type="button" onClick={filters.reset} className={BUTTON_SUB}>
                絞り込みをやめる
            </button>
        </Empty>
    );

    return (
        <div className="grid grid-cols-1 gap-7 md:grid-cols-2 md:items-start md:gap-12">
            {toastMsg && (
                <p
                    role="status"
                    className="fixed bottom-24 left-1/2 z-[60] w-max max-w-[92vw] -translate-x-1/2 rounded-[20px] bg-action px-5 py-3 text-center text-sm font-bold text-action-on"
                >
                    {toastMsg}
                </p>
            )}

            <div>
                <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold">株の評価額</h2>
                    <div className="flex items-center text-[13px] text-sub">
                        <span>{quotesLoading ? '更新しています' : quotesUpdatedAt && `${quotesUpdatedAt} 時点`}</span>
                        <button
                            type="button"
                            aria-label="株価を更新"
                            disabled={quotesLoading}
                            onClick={() => onRefreshQuotes(true)}
                            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-foreground disabled:opacity-40"
                        >
                            <Icon name="refresh" size={22} />
                        </button>
                    </div>
                </div>
                <p className="text-[42px] leading-tight font-bold tracking-tight">{formatJpy(totals.valuation)}</p>
                <p className="mt-1 flex flex-wrap gap-x-5">
                    <span>
                        損益{' '}
                        <b className={totals.profit < 0 ? 'text-alert' : ''}>
                            {totals.profit < 0 ? '−' : '+'}
                            {Math.abs(Math.round(totals.profit)).toLocaleString('ja-JP')}
                        </b>
                        （{totals.profitRate < 0 ? '−' : '+'}
                        {Math.abs(totals.profitRate)}%）
                    </span>
                    <span>
                        配当 <b>{Math.round(totals.annualDividend).toLocaleString('ja-JP')}</b>/年
                    </span>
                </p>
                {(hasUsStocks || isFxFallback) && (
                    <p className="text-[13px] text-sub">
                        1ドル {rate.toFixed(2)}円で計算{isFxFallback && '（為替を取得できないため仮の値）'}
                    </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-2.5 rounded-[22px] bg-invest-soft p-3 pl-[18px]">
                    <p>
                        <span className="block text-[13px]">待機から株に使える</span>
                        <b className={`text-[22px] leading-tight ${availableForStock < 0 ? 'text-alert' : ''}`}>
                            {formatJpy(availableForStock)}
                        </b>
                    </p>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setDividendModalOpen(true)}
                            className="h-11 rounded-full border border-foreground px-4 text-[15px] font-bold whitespace-nowrap"
                        >
                            配当を記録
                        </button>
                        <button
                            type="button"
                            onClick={() => openTrade('existing')}
                            className="h-11 rounded-full bg-action px-[18px] text-[15px] font-bold whitespace-nowrap text-action-on"
                        >
                            売買
                        </button>
                    </div>
                    {nisaReserved > 0 && (
                        <p className="w-full text-[13px]">
                            待機 {Math.round(investCash).toLocaleString('ja-JP')}円から、今月の積立の予定{' '}
                            {Math.round(nisaReserved).toLocaleString('ja-JP')}円を除いた額です
                        </p>
                    )}
                </div>

                <div className="mt-6">
                    <BalanceBoard
                        stocks={enrichedHeld}
                        currentFloorFilter={heldFloorFilter}
                        onSelectFloor={(f) => {
                            setActiveTab('held');
                            setHeldFloorFilter((prev) => (prev === f ? 'all' : f));
                        }}
                    />
                </div>
            </div>

            <div>
                <div className="flex items-center gap-[clamp(10px,4vw,20px)] border-b border-line">
                    {(
                        [
                            ['held', `保有 ${enrichedHeld.length}`],
                            ['watch', `検討 ${enrichedWatch.length}`],
                            ['recommended', `おすすめ ${enrichedRecommended.length}`],
                            ['sync', '連携'],
                        ] as [FinanceTab, string][]
                    ).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={activeTab === id}
                            onClick={() => setActiveTab(id)}
                            className={`-mb-px h-12 border-b-[3px] text-[15px] whitespace-nowrap ${
                                activeTab === id ? 'border-foreground font-bold' : 'border-transparent text-sub'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                    {(activeTab === 'held' || isWatchTab) && (
                        <button
                            type="button"
                            aria-label="絞り込む"
                            aria-expanded={showFilters}
                            onClick={() => setShowFilters((prev) => !prev)}
                            className="-mr-2 ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                        >
                            <Icon name="filter" size={22} />
                        </button>
                    )}
                </div>

                {(activeTab === 'held' || isWatchTab) && (
                    <>
                        {showFilters && (
                            <div className="grid grid-cols-2 gap-3 pt-4">
                                {isWatchTab ? (
                                    <>
                                        <FilterSelect
                                            label="状態"
                                            options={WATCH_FILTERS}
                                            value={watchFilter}
                                            onChange={setWatchFilter}
                                        />
                                        <FilterSelect
                                            label="並び順"
                                            options={WATCH_SORTS}
                                            value={watchSort}
                                            onChange={setWatchSort}
                                        />
                                        <FilterSelect
                                            label="役割"
                                            options={FLOOR_FILTERS}
                                            value={watchFloorFilter}
                                            onChange={setWatchFloorFilter}
                                        />
                                        <FilterSelect
                                            label="市場"
                                            options={MARKET_FILTERS}
                                            value={watchMarketFilter}
                                            onChange={setWatchMarketFilter}
                                        />
                                    </>
                                ) : (
                                    <>
                                        <FilterSelect
                                            label="状態"
                                            options={HELD_FILTERS}
                                            value={heldFilter}
                                            onChange={setHeldFilter}
                                        />
                                        <FilterSelect
                                            label="役割"
                                            options={FLOOR_FILTERS}
                                            value={heldFloorFilter}
                                            onChange={setHeldFloorFilter}
                                        />
                                        <FilterSelect
                                            label="市場"
                                            options={MARKET_FILTERS}
                                            value={heldMarketFilter}
                                            onChange={setHeldMarketFilter}
                                        />
                                    </>
                                )}
                            </div>
                        )}
                        {filters.isActive && filters.count > 0 && (
                            <p className="flex items-center justify-between pt-2 text-sm">
                                絞り込んで {filters.count}件を表示中
                                <button type="button" onClick={filters.reset} className={TEXT_BUTTON}>
                                    絞り込みをやめる
                                </button>
                            </p>
                        )}
                    </>
                )}

                {activeTab === 'held' &&
                    (enrichedHeld.length === 0 ? (
                        <Empty text="持っている株を登録すると、ここに並びます">
                            <button type="button" onClick={() => openTrade('new')} className={BUTTON_MAIN}>
                                銘柄を登録
                            </button>
                            <button type="button" onClick={() => setActiveTab('sync')} className={BUTTON_SUB}>
                                スプレッドシートから取り込む
                            </button>
                        </Empty>
                    ) : filteredHeld.length === 0 ? (
                        noMatch
                    ) : (
                        renderGroups(filteredHeld)
                    ))}

                {isWatchTab && (
                    <>
                        {enrichedWatch.length === 0 ? (
                            <Empty text="気になる銘柄と買いたい値段を入れると、買い時をお知らせします" />
                        ) : filteredWatch.length === 0 ? (
                            noMatch
                        ) : watchSort === 'near' ? (
                            renderGroups(filteredWatch)
                        ) : (
                            <div className="pt-2">{renderStocks(filteredWatch)}</div>
                        )}
                        <button
                            type="button"
                            onClick={() => setIsAddingWatch(true)}
                            className={`${BUTTON_SUB} mt-5 w-full`}
                        >
                            検討する銘柄を追加
                        </button>
                    </>
                )}

                {activeTab === 'recommended' &&
                    (enrichedRecommended.length === 0 ? (
                        <Empty text="スプレッドシートのシート4を取り込むと、Geminiが見つけた候補がここに並びます">
                            <button type="button" onClick={() => setActiveTab('sync')} className={BUTTON_SUB}>
                                連携を開く
                            </button>
                        </Empty>
                    ) : (
                        <>
                            <p className="pt-4 text-[13px] text-sub">
                                Geminiが見つけた候補です。気になる銘柄は検討に移せます。
                            </p>
                            {renderStocks(enrichedRecommended)}
                            <button
                                type="button"
                                onClick={async () => {
                                    if (!confirm('おすすめの候補をすべて消しますか？')) return;
                                    await onUpdatePortfolio({ ...portfolio, recommendedStocks: [] });
                                    showToast('おすすめの候補を消しました');
                                }}
                                className="mt-3 min-h-11 text-sm font-bold text-alert"
                            >
                                候補をすべて消す
                            </button>
                        </>
                    ))}

                {activeTab === 'sync' && (
                    <GasSyncPanel
                        gasConfig={portfolio.gasConfig || { webAppUrl: '', passphrase: '' }}
                        heldCount={enrichedHeld.length}
                        watchCount={enrichedWatch.length}
                        recommendedCount={enrichedRecommended.length}
                        onSaveConfig={(gasConfig) => onUpdatePortfolio({ ...portfolio, gasConfig })}
                        onSyncSheets={onSyncGas}
                        onPushSheets={onPushGas}
                    />
                )}
            </div>

            {isAddingWatch && (
                <AddWatchDialog
                    watchStocks={portfolio.watchStocks || []}
                    onAdd={handleAddWatch}
                    onClose={() => setIsAddingWatch(false)}
                />
            )}

            <TradeModal
                state={tradeModal}
                heldStocks={enrichedHeld}
                watchStocks={enrichedWatch}
                usdJpy={rate}
                isFxFallback={isFxFallback}
                availableForStock={availableForStock}
                onClose={() => setTradeModal((prev) => ({ ...prev, open: false }))}
                onSubmitBuyExisting={async (params) => showToast(await onTradeBuyExisting(params))}
                onSubmitSell={async (params) => showToast(await onTradeSell(params))}
                onSubmitNew={async (params) => showToast(await onTradeNew(params))}
            />

            <DividendModal
                open={dividendModalOpen}
                heldStocks={enrichedHeld}
                usdJpy={rate}
                dividendSettings={dividendSettings}
                onClose={() => setDividendModalOpen(false)}
                onSubmit={async (params) => showToast(await onRecordDividend(params))}
            />
        </div>
    );
};
