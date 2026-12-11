import React, { useEffect, useState } from 'react';
import { DividendSettings, EnrichedStock, StrategyFloor } from '@/app/types';
import {
    SECTOR_OPTIONS,
    formatJpy,
    formatNativePrice,
    formatStrategyFloorsShort,
    getTodayJstStr,
    normalizePurchaseDate,
    normalizeSymbolInput,
    parseOptionalNumber,
    parseOptionalPrice,
} from '@/lib/financeUtils';
import { FloorSelector } from './FloorSelector';

export type TradeModalState = {
    open: boolean;
    mode: 'existing' | 'sell' | 'new';
    selectedKey: string; // "held:<id>" or "watch:<id>"
    presetShares?: number;
};

type TradeModalProps = {
    state: TradeModalState;
    heldStocks: EnrichedStock[];
    watchStocks: EnrichedStock[];
    usdJpy: number;
    isFxFallback: boolean;
    availableForStock: number;
    onClose: () => void;
    onSubmitBuyExisting: (params: {
        targetSheet: 'held' | 'watch';
        stockId: string;
        shares: number;
        price: number;
        purchaseDate: string;
        deductFromWallet: boolean;
    }) => Promise<void>;
    onSubmitSell: (params: {
        stockId: string;
        shares: number;
        price: number;
        returnToWallet: boolean;
    }) => Promise<void>;
    onSubmitNew: (params: {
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
    }) => Promise<void>;
};

export const TradeModal: React.FC<TradeModalProps> = ({
    state,
    heldStocks,
    watchStocks,
    usdJpy,
    isFxFallback,
    availableForStock,
    onClose,
    onSubmitBuyExisting,
    onSubmitSell,
    onSubmitNew,
}) => {
    const [mode, setMode] = useState<'existing' | 'sell' | 'new'>(state.mode);
    const [submitting, setSubmitting] = useState(false);

    // 買い増し・購入
    const [buyKey, setBuyKey] = useState(state.selectedKey);
    const [buyShares, setBuyShares] = useState('');
    const [buyPrice, setBuyPrice] = useState('');
    const [buyDate, setBuyDate] = useState(getTodayJstStr());
    const [buyDeductWallet, setBuyDeductWallet] = useState(true);

    // 売却
    const [sellKey, setSellKey] = useState(state.selectedKey);
    const [sellShares, setSellShares] = useState(state.presetShares ? String(state.presetShares) : '');
    const [sellPrice, setSellPrice] = useState('');
    const [sellReturnWallet, setSellReturnWallet] = useState(true);

    // 新規銘柄
    const [newMarket, setNewMarket] = useState<'JP' | 'US'>('JP');
    const [newSymbol, setNewSymbol] = useState('');
    const [newName, setNewName] = useState('');
    const [newShares, setNewShares] = useState('');
    const [newPrice, setNewPrice] = useState('');
    const [newDividend, setNewDividend] = useState('');
    const [newAccount, setNewAccount] = useState('NISA成長投資枠');
    const [newSector, setNewSector] = useState('');
    const [newPurchaseDate, setNewPurchaseDate] = useState(getTodayJstStr());
    const [newExit, setNewExit] = useState('');
    const [newMemo, setNewMemo] = useState('');
    const [newFloors, setNewFloors] = useState<StrategyFloor[]>([]);
    const [newIsTarget, setNewIsTarget] = useState(true);
    const [newDeductWallet, setNewDeductWallet] = useState(true);

    const findStockByKey = (key: string): EnrichedStock | null => {
        if (!key.includes(':')) return null;
        const [sheet, id] = key.split(':');
        const list = sheet === 'watch' ? watchStocks : heldStocks;
        return list.find((s) => s.id === id) || null;
    };

    useEffect(() => {
        if (!state.open) return;
        setMode(state.mode);
        setSubmitting(false);

        const lookupByKey = (key: string): EnrichedStock | null => {
            if (!key.includes(':')) return null;
            const [sheet, id] = key.split(':');
            const list = sheet === 'watch' ? watchStocks : heldStocks;
            return list.find((s) => s.id === id) || null;
        };

        if (state.mode === 'existing') {
            setBuyKey(state.selectedKey);
            setBuyShares('');
            const st = lookupByKey(state.selectedKey);
            setBuyPrice(st && st.currentPrice > 0 ? String(st.currentPrice) : '');
            setBuyDate(st && st.sheetTarget === 'held' ? st.purchaseDate || getTodayJstStr() : getTodayJstStr());
            setBuyDeductWallet(true);
        } else if (state.mode === 'sell') {
            setSellKey(state.selectedKey);
            setSellShares(state.presetShares ? String(state.presetShares) : '');
            const st = lookupByKey(state.selectedKey);
            setSellPrice(st && st.currentPrice > 0 ? String(st.currentPrice) : '');
            setSellReturnWallet(true);
        } else {
            setNewMarket('JP');
            setNewSymbol('');
            setNewName('');
            setNewShares('');
            setNewPrice('');
            setNewDividend('');
            setNewAccount('NISA成長投資枠');
            setNewSector('');
            setNewPurchaseDate(getTodayJstStr());
            setNewExit('');
            setNewMemo('');
            setNewFloors([]);
            setNewIsTarget(true);
            setNewDeductWallet(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state]);

    if (!state.open) return null;

    const selectedBuyStock = findStockByKey(buyKey);
    const selectedSellStock = findStockByKey(sellKey);

    const handleBuyStockChange = (nextKey: string) => {
        setBuyKey(nextKey);
        const st = findStockByKey(nextKey);
        if (st) {
            setBuyPrice(st.currentPrice > 0 ? String(st.currentPrice) : '');
            setBuyDate(st.sheetTarget === 'held' ? st.purchaseDate || getTodayJstStr() : getTodayJstStr());
        } else {
            setBuyPrice('');
        }
    };

    const handleSellStockChange = (nextKey: string) => {
        setSellKey(nextKey);
        const st = findStockByKey(nextKey);
        if (st) {
            setSellPrice(st.currentPrice > 0 ? String(st.currentPrice) : '');
        } else {
            setSellPrice('');
        }
    };

    // 支払見込み額計算
    const buySharesNum = parseOptionalNumber(buyShares);
    const buyPriceNum = parseOptionalPrice(buyPrice);
    const buyCostJpy =
        selectedBuyStock && buySharesNum && buySharesNum > 0 && buyPriceNum
            ? Math.round(buySharesNum * buyPriceNum * (selectedBuyStock.isUS ? usdJpy : 1))
            : null;

    const sellSharesNum = parseOptionalNumber(sellShares);
    const sellPriceNum = parseOptionalPrice(sellPrice);
    const sellProceedsJpy =
        selectedSellStock && sellSharesNum && sellSharesNum > 0 && sellPriceNum
            ? Math.round(sellSharesNum * sellPriceNum * (selectedSellStock.isUS ? usdJpy : 1))
            : null;
    const sellProfitJpy =
        selectedSellStock && sellSharesNum && sellSharesNum > 0 && sellPriceNum
            ? Math.round(
                  (sellPriceNum - selectedSellStock.avgPrice) *
                      sellSharesNum *
                      (selectedSellStock.isUS ? usdJpy : 1)
              )
            : null;

    const newNorm = normalizeSymbolInput(newSymbol, newMarket);
    const newIsUS = newNorm.isValid ? newNorm.isUS : newMarket === 'US';
    const newSharesNum = parseOptionalNumber(newShares);
    const newPriceNum = parseOptionalPrice(newPrice);
    const newCostJpy =
        newSharesNum && newSharesNum > 0 && newPriceNum
            ? Math.round(newSharesNum * newPriceNum * (newIsUS ? usdJpy : 1))
            : null;

    const submitExisting = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedBuyStock) return alert('買う銘柄を選択してください。');
        if (!buySharesNum || buySharesNum <= 0 || !buyPriceNum) {
            return alert('購入株数と購入単価を0より大きい数字で入力してください。');
        }
        const parsedDate = buyDate.trim() ? normalizePurchaseDate(buyDate) : '';
        if (buyDate.trim() && !parsedDate) {
            return alert('購入日は正しい日付で入力してください。');
        }
        setSubmitting(true);
        try {
            await onSubmitBuyExisting({
                targetSheet: selectedBuyStock.sheetTarget === 'watch' ? 'watch' : 'held',
                stockId: selectedBuyStock.id,
                shares: buySharesNum,
                price: buyPriceNum,
                purchaseDate:
                    selectedBuyStock.sheetTarget === 'watch'
                        ? parsedDate || getTodayJstStr()
                        : parsedDate,
                deductFromWallet: buyDeductWallet,
            });
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    const submitSell = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedSellStock) return alert('売却する銘柄を選択してください。');
        if (!sellSharesNum || sellSharesNum <= 0 || !sellPriceNum) {
            return alert('売却株数と売却単価を0より大きい数字で入力してください。');
        }
        if (sellSharesNum > selectedSellStock.shares) {
            return alert(`売却株数が保有株数（${selectedSellStock.shares}株）を超えています。`);
        }
        setSubmitting(true);
        try {
            await onSubmitSell({
                stockId: selectedSellStock.id,
                shares: sellSharesNum,
                price: sellPriceNum,
                returnToWallet: sellReturnWallet,
            });
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    const submitNew = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newNorm.isValid || !newNorm.cleanSymbol) {
            return alert('国内証券コード（例: 2337 / 130A）または米国株ティッカー（例: AAPL / VYM / BRK.B）を入力してください。');
        }
        if (!newName.trim() || !newSharesNum || newSharesNum <= 0 || !newPriceNum) {
            return alert('銘柄名・購入株数・取得単価を正しく入力してください。');
        }
        const divParsed = parseOptionalNumber(newDividend);
        if (newDividend.trim() !== '' && (divParsed === null || divParsed < 0)) {
            return alert('「1株年間配当」は0以上の数字で入力してください。');
        }
        const exitParsed = parseOptionalPrice(newExit);
        if (newExit.trim() !== '' && exitParsed === null) {
            return alert('「撤退金額」は0より大きい数字で入力してください。');
        }
        const parsedDate = normalizePurchaseDate(newPurchaseDate) || getTodayJstStr();
        setSubmitting(true);
        try {
            await onSubmitNew({
                symbol: newNorm.cleanSymbol,
                name: newName.trim(),
                shares: newSharesNum,
                avgPrice: newPriceNum,
                dividend: divParsed ?? 0,
                account: newAccount.trim() || 'NISA成長投資枠',
                sector: newSector.trim(),
                purchaseDate: parsedDate,
                exitPrice: exitParsed,
                memo: newMemo.trim(),
                isTarget: newIsTarget,
                strategyFloors: newFloors,
                isUS: newIsUS,
                deductFromWallet: newDeductWallet,
            });
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="card-glass bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 flex flex-col gap-4 shadow-2xl max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                    <div>
                        <h3 className="font-bold text-base text-white">💼 取引の登録</h3>
                        <p className="text-[11px] text-slate-400">
                            個別株に使える予算: <strong className="text-indigo-300">{formatJpy(availableForStock)}</strong>
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-white text-lg">
                        ✕
                    </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl">
                    <button
                        type="button"
                        onClick={() => setMode('existing')}
                        className={`py-2 text-xs rounded-lg transition ${
                            mode === 'existing'
                                ? 'font-bold bg-indigo-600 text-white'
                                : 'font-medium text-slate-400 hover:text-white'
                        }`}
                    >
                        買い増し・購入
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('sell')}
                        className={`py-2 text-xs rounded-lg transition ${
                            mode === 'sell'
                                ? 'font-bold bg-rose-600 text-white'
                                : 'font-medium text-slate-400 hover:text-white'
                        }`}
                    >
                        売却 (手放す)
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('new')}
                        className={`py-2 text-xs rounded-lg transition ${
                            mode === 'new'
                                ? 'font-bold bg-indigo-600 text-white'
                                : 'font-medium text-slate-400 hover:text-white'
                        }`}
                    >
                        新規銘柄
                    </button>
                </div>

                {mode === 'existing' && (
                    <form onSubmit={submitExisting} className="flex flex-col gap-3 text-xs">
                        <div>
                            <label className="block text-slate-400 mb-1">
                                買う銘柄（保有銘柄 または 購入検討銘柄）
                            </label>
                            <select
                                value={buyKey}
                                onChange={(e) => handleBuyStockChange(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-indigo-500"
                            >
                                <option value="">-- 買う銘柄を選択してください --</option>
                                {heldStocks.length > 0 && (
                                    <optgroup label="💼 保有中（買い増し）">
                                        {heldStocks.map((s) => (
                                            <option key={s.id} value={`held:${s.id}`}>
                                                {s.isUS ? '🇺🇸 ' : ''}
                                                {formatStrategyFloorsShort(s.strategyFloors)
                                                    ? `[${formatStrategyFloorsShort(s.strategyFloors)}] `
                                                    : ''}
                                                {s.name} ({s.symbol}) - 保有: {s.shares}
                                                {s.sharesUnit}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                                {watchStocks.length > 0 && (
                                    <optgroup label="🌱 購入検討銘柄（買って保有へ移動）">
                                        {watchStocks.map((s) => (
                                            <option key={s.id} value={`watch:${s.id}`}>
                                                {s.isUS ? '🇺🇸 ' : ''}
                                                {formatStrategyFloorsShort(s.strategyFloors)
                                                    ? `[${formatStrategyFloorsShort(s.strategyFloors)}] `
                                                    : ''}
                                                {s.name} ({s.symbol}) - 検討中
                                                {s.currentPrice > 0
                                                    ? ` ・ 現在 ${formatNativePrice(s.currentPrice, s.isUS)}`
                                                    : ''}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                            </select>
                            {selectedBuyStock && (
                                <div className="text-xs text-indigo-300 mt-1 pl-1 leading-relaxed">
                                    {selectedBuyStock.sheetTarget === 'held'
                                        ? `${selectedBuyStock.isUS ? '🇺🇸 米国株（USD） | ' : ''}現在の保有: ${
                                              selectedBuyStock.shares
                                          }${selectedBuyStock.sharesUnit} | 平均買値: ${formatNativePrice(
                                              selectedBuyStock.avgPrice,
                                              selectedBuyStock.isUS
                                          )}`
                                        : `🌱 購入検討から保有へ移動します | 現在値: ${formatNativePrice(
                                              selectedBuyStock.currentPrice,
                                              selectedBuyStock.isUS
                                          )}`}
                                </div>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">買った株数</label>
                                <input
                                    type="number"
                                    step="any"
                                    required
                                    value={buyShares}
                                    onChange={(e) => setBuyShares(e.target.value)}
                                    placeholder="例: 10"
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    購入単価（{selectedBuyStock?.isUS ? 'USD・ドル' : '円'}）
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    required
                                    value={buyPrice}
                                    onChange={(e) => setBuyPrice(e.target.value)}
                                    placeholder={selectedBuyStock?.isUS ? '例: 125.50' : '例: 750'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-indigo-500 tabular-nums"
                                />
                            </div>
                        </div>

                        {buyCostJpy !== null && selectedBuyStock && (
                            <div className="rounded-xl bg-slate-950/75 border border-indigo-500/35 px-3 py-2 text-[11px] text-indigo-200 leading-relaxed tabular-nums">
                                {selectedBuyStock.isUS ? (
                                    <>
                                        🇺🇸 購入金額:{' '}
                                        <strong>
                                            $
                                            {((buySharesNum || 0) * (buyPriceNum || 0)).toLocaleString('en-US', {
                                                minimumFractionDigits: 2,
                                                maximumFractionDigits: 2,
                                            })}
                                        </strong>{' '}
                                        ➔ 円換算支払見込み: <strong className="text-white">{formatJpy(buyCostJpy)}</strong>{' '}
                                        <span className="text-slate-400">
                                            （$1=¥{usdJpy.toFixed(2)}
                                            {isFxFallback ? ' 参考レート' : ''}）
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        🇯🇵 購入金額（投資待機資金から引く額）:{' '}
                                        <strong className="text-white">{formatJpy(buyCostJpy)}</strong>
                                    </>
                                )}
                            </div>
                        )}

                        <div>
                            <label className="block text-slate-400 mb-1">購入日（保有開始日）</label>
                            <input
                                type="date"
                                value={buyDate}
                                onChange={(e) => setBuyDate(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                            />
                        </div>

                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={buyDeductWallet}
                                onChange={(e) => setBuyDeductWallet(e.target.checked)}
                                className="w-4 h-4 rounded text-indigo-600 bg-slate-900 border-slate-700"
                            />
                            <span className="text-xs text-slate-300">
                                💰 <strong>投資待機資金から自動で支払う</strong>（財布アプリの履歴にも記録）
                            </span>
                        </label>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition disabled:opacity-50"
                        >
                            {submitting
                                ? '登録中…'
                                : selectedBuyStock?.sheetTarget === 'watch'
                                ? '購入を登録（保有へ移動）'
                                : '買い増しを登録'}
                        </button>
                    </form>
                )}

                {mode === 'sell' && (
                    <form onSubmit={submitSell} className="flex flex-col gap-3 text-xs">
                        <div>
                            <label className="block text-slate-400 mb-1">売却する銘柄（保有銘柄）</label>
                            <select
                                value={sellKey}
                                onChange={(e) => handleSellStockChange(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-rose-500"
                            >
                                <option value="">-- 売却する銘柄を選択してください --</option>
                                {heldStocks.map((s) => (
                                    <option key={s.id} value={`held:${s.id}`}>
                                        {s.isUS ? '🇺🇸 ' : ''}
                                        {formatStrategyFloorsShort(s.strategyFloors)
                                            ? `[${formatStrategyFloorsShort(s.strategyFloors)}] `
                                            : ''}
                                        {s.name} ({s.symbol}) - 保有: {s.shares}
                                        {s.sharesUnit}
                                    </option>
                                ))}
                            </select>
                            {selectedSellStock && (
                                <>
                                    <div className="text-xs text-rose-300 mt-1 pl-1">
                                        保有数量: {selectedSellStock.shares}
                                        {selectedSellStock.sharesUnit} | 取得単価:{' '}
                                        {formatNativePrice(selectedSellStock.avgPrice, selectedSellStock.isUS)} | 現在値:{' '}
                                        {formatNativePrice(selectedSellStock.currentPrice, selectedSellStock.isUS)}
                                    </div>
                                    {selectedSellStock.strategyFloors.includes('2F') ? (
                                        <div className="mt-2 p-2.5 rounded-xl border border-cyan-500/45 bg-cyan-950/35 text-cyan-100 text-[11px] leading-relaxed">
                                            🚀 <strong>2階・成長回収枠</strong>（現在 買値比{' '}
                                            <strong>
                                                {selectedSellStock.dropFromAvg >= 0 ? '+' : ''}
                                                {selectedSellStock.dropFromAvg}%
                                            </strong>
                                            ）：利益を確定した資金は<strong>『投資待機資金』</strong>へ戻ります。
                                        </div>
                                    ) : selectedSellStock.strategyFloors.length > 0 ? (
                                        <div className="mt-2 p-2.5 rounded-xl border border-amber-500/45 bg-amber-950/35 text-amber-100 text-[11px] leading-relaxed">
                                            ⚠️ この銘柄は
                                            <strong>
                                                【{formatStrategyFloorsShort(selectedSellStock.strategyFloors)}】枠
                                            </strong>
                                            です。原則売らずに長期保有する方針のため、売却してよいか念のためご確認ください。
                                        </div>
                                    ) : null}
                                </>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <div className="flex justify-between items-center mb-1">
                                    <label className="text-slate-400">売却株数</label>
                                    {selectedSellStock && (
                                        <button
                                            type="button"
                                            onClick={() => setSellShares(String(selectedSellStock.shares))}
                                            className="text-xs text-indigo-400 hover:underline"
                                        >
                                            全株売却
                                        </button>
                                    )}
                                </div>
                                <input
                                    type="number"
                                    step="any"
                                    required
                                    value={sellShares}
                                    onChange={(e) => setSellShares(e.target.value)}
                                    placeholder="例: 10"
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-rose-500"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    売却単価（{selectedSellStock?.isUS ? 'USD・ドル' : '円'}）
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    required
                                    value={sellPrice}
                                    onChange={(e) => setSellPrice(e.target.value)}
                                    placeholder={selectedSellStock?.isUS ? '例: 130.00' : '例: 800'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-rose-500 tabular-nums"
                                />
                            </div>
                        </div>

                        {sellProceedsJpy !== null && sellProfitJpy !== null && selectedSellStock && (
                            <div className="rounded-xl bg-slate-950/75 border border-rose-500/35 px-3 py-2 text-[11px] text-rose-200 leading-relaxed tabular-nums">
                                売却代金: <strong className="text-white">{formatJpy(sellProceedsJpy)}</strong> ／ 概算損益:{' '}
                                <strong className={sellProfitJpy >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                    {sellProfitJpy >= 0 ? '+' : ''}
                                    {formatJpy(sellProfitJpy)}
                                </strong>
                            </div>
                        )}

                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={sellReturnWallet}
                                onChange={(e) => setSellReturnWallet(e.target.checked)}
                                className="w-4 h-4 rounded text-rose-600 bg-slate-950 border-slate-700"
                            />
                            <span className="text-slate-300">
                                売却代金を<strong>「投資待機資金」</strong>へ自動で戻す（100%）
                            </span>
                        </label>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="mt-2 bg-rose-600 hover:bg-rose-500 text-white font-semibold py-3 rounded-xl transition disabled:opacity-50"
                        >
                            {submitting ? '売却処理中…' : '売却を実行（確定損益を計算）'}
                        </button>
                    </form>
                )}

                {mode === 'new' && (
                    <form onSubmit={submitNew} className="flex flex-col gap-2.5 text-xs">
                        <p className="text-[11px] text-slate-400 leading-relaxed bg-slate-950/60 border border-slate-800 rounded-lg p-2">
                            💡 すでに「🎯 購入検討」にある銘柄を買った場合は、「買い増し・購入」から選ぶとラインを引き継げます。
                        </p>
                        <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
                            <button
                                type="button"
                                onClick={() => setNewMarket('JP')}
                                className={`py-1.5 text-xs rounded-lg transition ${
                                    !newIsUS
                                        ? 'font-bold bg-indigo-600 text-white'
                                        : 'font-medium text-slate-400 hover:text-white'
                                }`}
                            >
                                🇯🇵 国内株式（円）
                            </button>
                            <button
                                type="button"
                                onClick={() => setNewMarket('US')}
                                className={`py-1.5 text-xs rounded-lg transition ${
                                    newIsUS
                                        ? 'font-bold bg-sky-600 text-white'
                                        : 'font-medium text-slate-400 hover:text-white'
                                }`}
                            >
                                🇺🇸 米国株式（USD）
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    {newIsUS ? 'ティッカー（米国株）' : '証券コード（4文字）'}{' '}
                                    <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={newSymbol}
                                    onChange={(e) => {
                                        setNewSymbol(e.target.value);
                                        const n = normalizeSymbolInput(e.target.value, newMarket);
                                        if (n.isValid && n.market !== 'UNKNOWN') setNewMarket(n.market);
                                    }}
                                    placeholder="例: 2337 / 130A / AAPL"
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white uppercase outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    銘柄名 <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    placeholder={newIsUS ? '例: アップル / VYM' : '例: いちご'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    購入株数 <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="number"
                                    step="any"
                                    required
                                    value={newShares}
                                    onChange={(e) => setNewShares(e.target.value)}
                                    placeholder="例: 10"
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    取得単価（{newIsUS ? 'USD・$' : '円'}） <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    required
                                    value={newPrice}
                                    onChange={(e) => setNewPrice(e.target.value)}
                                    placeholder={newIsUS ? '例: 185.50' : '例: 381'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none tabular-nums"
                                />
                            </div>
                        </div>

                        {newCostJpy !== null && (
                            <div className="rounded-xl bg-slate-950/75 border border-indigo-500/35 px-3 py-2 text-[11px] text-indigo-200 leading-relaxed tabular-nums">
                                購入金額見込み: <strong className="text-white">{formatJpy(newCostJpy)}</strong>
                                {newIsUS && `（$1=¥${usdJpy.toFixed(2)}）`}
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">
                                    1株年間配当（{newIsUS ? 'USD' : '円'}・任意）
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={newDividend}
                                    onChange={(e) => setNewDividend(e.target.value)}
                                    placeholder={newIsUS ? '例: 3.48' : '例: 15.5'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">口座区分</label>
                                <input
                                    type="text"
                                    value={newAccount}
                                    onChange={(e) => setNewAccount(e.target.value)}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">業種（任意）</label>
                                <input
                                    type="text"
                                    list="finance-sector-options-new"
                                    value={newSector}
                                    onChange={(e) => setNewSector(e.target.value)}
                                    placeholder="例: 不動産業"
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">購入日</label>
                                <input
                                    type="date"
                                    value={newPurchaseDate}
                                    onChange={(e) => setNewPurchaseDate(e.target.value)}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">撤退金額（任意）</label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={newExit}
                                    onChange={(e) => setNewExit(e.target.value)}
                                    placeholder={newIsUS ? '例: 150.00' : '例: 310'}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none tabular-nums"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-slate-300 font-semibold mb-1.5">
                                🏢 3階建て戦略の役割（複数選択OK・任意）
                            </label>
                            <FloorSelector value={newFloors} onChange={setNewFloors} />
                        </div>

                        <div>
                            <label className="block text-slate-400 mb-1">投資メモ（任意）</label>
                            <input
                                type="text"
                                value={newMemo}
                                onChange={(e) => setNewMemo(e.target.value)}
                                placeholder="例: 350円以下で買い増し"
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                            />
                        </div>

                        <label className="flex items-center gap-2 pt-1 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={newIsTarget}
                                onChange={(e) => setNewIsTarget(e.target.checked)}
                                className="w-4 h-4 rounded text-indigo-600 bg-slate-950 border-slate-700"
                            />
                            <span className="text-slate-300">買い増し対象にする（下がった時の買い時ラインを表示する）</span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={newDeductWallet}
                                onChange={(e) => setNewDeductWallet(e.target.checked)}
                                className="w-4 h-4 rounded text-indigo-600 bg-slate-900 border-slate-700"
                            />
                            <span className="text-xs text-slate-300">
                                💰 <strong>投資待機資金から支払う</strong>（保有済み銘柄の登録だけならOFF）
                            </span>
                        </label>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition disabled:opacity-50"
                        >
                            {submitting ? '登録中…' : '保有銘柄へ新規追加'}
                        </button>

                        <datalist id="finance-sector-options-new">
                            {SECTOR_OPTIONS.map((sec) => (
                                <option key={sec} value={sec} />
                            ))}
                        </datalist>
                    </form>
                )}
            </div>
        </div>
    );
};

type DividendModalProps = {
    open: boolean;
    heldStocks: EnrichedStock[];
    usdJpy: number;
    dividendSettings: DividendSettings;
    onClose: () => void;
    onSubmit: (params: {
        stockSymbol?: string;
        stockName?: string;
        amountJpy: number;
        date: string;
        memo: string;
        distribution: DividendSettings;
    }) => Promise<void>;
};

export const DividendModal: React.FC<DividendModalProps> = ({
    open,
    heldStocks,
    usdJpy,
    dividendSettings,
    onClose,
    onSubmit,
}) => {
    const [selectedStockId, setSelectedStockId] = useState('');
    const [currency, setCurrency] = useState<'JPY' | 'USD'>('JPY');
    const [rawAmount, setRawAmount] = useState('');
    const [date, setDate] = useState(getTodayJstStr());
    const [memo, setMemo] = useState('');
    const [distMode, setDistMode] = useState(dividendSettings.mode);
    const [investRatio, setInvestRatio] = useState(dividendSettings.investRatio);
    const [otherTarget, setOtherTarget] = useState(dividendSettings.otherTarget);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setSelectedStockId('');
        setCurrency('JPY');
        setRawAmount('');
        setDate(getTodayJstStr());
        setMemo('');
        setDistMode(dividendSettings.mode);
        setInvestRatio(dividendSettings.investRatio);
        setOtherTarget(dividendSettings.otherTarget);
        setSubmitting(false);
    }, [open, dividendSettings]);

    if (!open) return null;

    const pickedStock = heldStocks.find((s) => s.id === selectedStockId) || null;
    const parsedNum = parseOptionalNumber(rawAmount);
    const amountJpy =
        parsedNum && parsedNum > 0
            ? Math.round(parsedNum * (currency === 'USD' ? usdJpy : 1))
            : 0;

    const handleSelectStock = (id: string) => {
        setSelectedStockId(id);
        const st = heldStocks.find((s) => s.id === id);
        if (st) {
            setCurrency(st.isUS ? 'USD' : 'JPY');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (amountJpy <= 0) {
            return alert('有効な配当金額を入力してください。');
        }
        const normDate = normalizePurchaseDate(date) || getTodayJstStr();
        const autoMemo = pickedStock
            ? `${pickedStock.name} (${pickedStock.symbol}) 配当金${
                  currency === 'USD' ? ` ($${parsedNum})` : ''
              }${memo.trim() ? ` - ${memo.trim()}` : ''}`
            : memo.trim() || '株式配当金';

        setSubmitting(true);
        try {
            await onSubmit({
                stockSymbol: pickedStock?.symbol,
                stockName: pickedStock?.name,
                amountJpy,
                date: normDate,
                memo: autoMemo,
                distribution: {
                    mode: distMode,
                    investRatio,
                    otherTarget,
                },
            });
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    const investPart = distMode === 'invest100' ? amountJpy : Math.floor(amountJpy * (investRatio / 100));
    const otherPart = amountJpy - investPart;

    return (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="card-glass bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 flex flex-col gap-4 shadow-2xl max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                    <h3 className="font-bold text-base text-white flex items-center gap-1.5">
                        <span>💰</span> 配当金を記録（財布アプリと自動連動）
                    </h3>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-white text-lg">
                        ✕
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-3 text-xs">
                    <div>
                        <label className="block text-slate-400 mb-1">銘柄（任意・未選択でも記録できます）</label>
                        <select
                            value={selectedStockId}
                            onChange={(e) => handleSelectStock(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-emerald-500"
                        >
                            <option value="">-- 銘柄を指定しない（まとめて記録など） --</option>
                            {heldStocks.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.isUS ? '🇺🇸 ' : ''}
                                    {s.name} ({s.symbol})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
                        <button
                            type="button"
                            onClick={() => setCurrency('JPY')}
                            className={`py-1.5 rounded-lg transition ${
                                currency === 'JPY'
                                    ? 'bg-emerald-600 text-white font-bold'
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            🇯🇵 円（JPY）
                        </button>
                        <button
                            type="button"
                            onClick={() => setCurrency('USD')}
                            className={`py-1.5 rounded-lg transition ${
                                currency === 'USD'
                                    ? 'bg-sky-600 text-white font-bold'
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            🇺🇸 ドル（USD・自動円換算）
                        </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="block text-slate-300 font-semibold mb-1">
                                受取配当金（{currency === 'USD' ? 'USD・$' : '円'}） <span className="text-rose-400">*</span>
                            </label>
                            <input
                                type="text"
                                inputMode="decimal"
                                required
                                value={rawAmount}
                                onChange={(e) => setRawAmount(e.target.value)}
                                placeholder={currency === 'USD' ? '例: 12.50' : '例: 3500'}
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-sm outline-none focus:border-emerald-500 tabular-nums"
                            />
                        </div>
                        <div>
                            <label className="block text-slate-300 font-semibold mb-1">受取日</label>
                            <input
                                type="date"
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-xs outline-none focus:border-emerald-500"
                            />
                        </div>
                    </div>

                    {amountJpy > 0 && (
                        <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-3 text-[11px] space-y-1">
                            <div className="text-emerald-200 font-bold">
                                反映合計: {formatJpy(amountJpy)}
                                {currency === 'USD' && `（$1 = ¥${usdJpy.toFixed(2)} で円換算）`}
                            </div>
                            <div className="text-slate-300">
                                ➔ 投資待機資金へ: <strong className="text-white">{formatJpy(investPart)}</strong>
                                {otherPart > 0 && (
                                    <>
                                        {' '}
                                        ／ {otherTarget === 'defense' ? '生活防衛資金' : 'プール金'}へ:{' '}
                                        <strong className="text-pink-300">{formatJpy(otherPart)}</strong>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2">
                        <div className="font-semibold text-slate-200">振り分けルール（設定から初期値を読み込み）</div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setDistMode('invest100')}
                                className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition ${
                                    distMode === 'invest100'
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-800 text-slate-400'
                                }`}
                            >
                                100% 投資待機資金
                            </button>
                            <button
                                type="button"
                                onClick={() => setDistMode('split')}
                                className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition ${
                                    distMode === 'split'
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-800 text-slate-400'
                                }`}
                            >
                                一部を別枠へ
                            </button>
                        </div>

                        {distMode === 'split' && (
                            <div className="space-y-2 pt-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-indigo-300 font-bold w-20">投資 {investRatio}%</span>
                                    <input
                                        type="range"
                                        min={0}
                                        max={100}
                                        step={10}
                                        value={investRatio}
                                        onChange={(e) => setInvestRatio(Number(e.target.value))}
                                        className="flex-1 accent-emerald-500"
                                    />
                                    <span className="text-pink-300 font-bold w-24 text-right">
                                        {otherTarget === 'defense' ? '防衛' : 'プール'} {100 - investRatio}%
                                    </span>
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setOtherTarget('target')}
                                        className={`px-2.5 py-1 rounded font-bold ${
                                            otherTarget === 'target'
                                                ? 'bg-pink-500 text-white'
                                                : 'bg-slate-800 text-slate-400'
                                        }`}
                                    >
                                        🎁 プール金へ
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setOtherTarget('defense')}
                                        className={`px-2.5 py-1 rounded font-bold ${
                                            otherTarget === 'defense'
                                                ? 'bg-emerald-600 text-white'
                                                : 'bg-slate-800 text-slate-400'
                                        }`}
                                    >
                                        🏰 生活防衛資金へ
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="block text-slate-400 mb-1">メモ（任意）</label>
                        <input
                            type="text"
                            value={memo}
                            onChange={(e) => setMemo(e.target.value)}
                            placeholder="例: 6月権利確定分"
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white outline-none"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="mt-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-3 rounded-xl transition shadow-md disabled:opacity-50"
                    >
                        {submitting ? '反映中…' : '配当金を反映する'}
                    </button>
                </form>
            </div>
        </div>
    );
};
