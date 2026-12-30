import React, { useEffect, useState } from 'react';
import { DividendSettings, EnrichedStock, StrategyFloor } from '@/app/types';
import {
    MAX_MONEY_JPY,
    MAX_STOCK_PRICE,
    MAX_STOCK_SHARES,
    canonicalSymbolKey,
    formatJpy,
    formatNativePrice,
    formatStrategyFloorsShort,
    getTodayJstStr,
    normalizePurchaseDate,
    normalizeSymbolInput,
    parseOptionalNumber,
    parseOptionalPrice,
} from '@/lib/financeUtils';
import {
    BUTTON_MAIN,
    Dialog,
    Field,
    INPUT,
    SUMMARY,
    Segmented,
    SplitSlider,
    Switch,
    TEXT_BUTTON,
} from '../ui';
import { MARKET_OPTIONS } from './AddWatchDialog';
import { FloorSelector } from './FloorSelector';
import { SectorInput } from './StockFields';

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

const StockOptions = ({ stocks, sheet }: { stocks: EnrichedStock[]; sheet: 'held' | 'watch' }) => (
    <>
        {stocks.map((s) => (
            <option key={s.id} value={`${sheet}:${s.id}`}>
                {s.name}（{s.symbol}）
            </option>
        ))}
    </>
);

const SharesInput = ({
    label,
    value,
    onChange,
}: {
    label: string;
    value: string;
    onChange: (next: string) => void;
}) => (
    <Field label={label}>
        <input
            type="number"
            inputMode="decimal"
            step="any"
            required
            className={INPUT}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    </Field>
);

const PriceInput = ({
    label,
    isUS,
    isOptional = false,
    value,
    onChange,
}: {
    label: string;
    isUS: boolean;
    isOptional?: boolean;
    value: string;
    onChange: (next: string) => void;
}) => (
    <Field label={`${label}（${isUS ? 'ドル' : '円'}）`}>
        <input
            type="text"
            inputMode="decimal"
            required={!isOptional}
            className={INPUT}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    </Field>
);

const Total = ({ label, amount, note }: { label: string; amount: number; note?: React.ReactNode }) => (
    <div className="rounded-[18px] bg-invest-soft px-4 py-3">
        <p className="flex items-baseline justify-between gap-3">
            {label}
            <b className="text-xl">{formatJpy(amount)}</b>
        </p>
        {note && <p className="text-[13px]">{note}</p>}
    </div>
);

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
        if (buySharesNum > MAX_STOCK_SHARES) {
            return alert(`購入株数は${MAX_STOCK_SHARES.toLocaleString()}株以下で入力してください。`);
        }
        if (buyPriceNum > MAX_STOCK_PRICE) {
            return alert('購入単価は10億以下で入力してください。');
        }
        if (buyCostJpy === null || !Number.isFinite(buyCostJpy) || buyCostJpy > MAX_MONEY_JPY) {
            return alert('取引合計金額が上限（10億円）を超えています。入力内容を確認してください。');
        }
        if (buyDeductWallet && buyCostJpy > availableForStock) {
            const ok = window.confirm(
                `購入金額（${formatJpy(buyCostJpy)}）が株に使える待機資金（${formatJpy(availableForStock)}）を超えています（待機残高がマイナスになります）。このまま記録しますか？`
            );
            if (!ok) return;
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
        } catch (err) {
            alert(err instanceof Error ? err.message : '購入記録の保存に失敗しました。');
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
        if (sellSharesNum > MAX_STOCK_SHARES) {
            return alert(`売却株数は${MAX_STOCK_SHARES.toLocaleString()}株以下で入力してください。`);
        }
        if (sellPriceNum > MAX_STOCK_PRICE) {
            return alert('売却単価は10億以下で入力してください。');
        }
        if (sellProceedsJpy === null || !Number.isFinite(sellProceedsJpy) || sellProceedsJpy > MAX_MONEY_JPY) {
            return alert('取引合計金額が上限（10億円）を超えています。入力内容を確認してください。');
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
        } catch (err) {
            alert(err instanceof Error ? err.message : '売却記録の保存に失敗しました。');
        } finally {
            setSubmitting(false);
        }
    };

    const submitNew = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newNorm.isValid || !newNorm.cleanSymbol) {
            return alert('国内証券コード（例: 2337 / 130A）または米国株ティッカー（例: AAPL / VYM / BRK.B）を入力してください。');
        }
        const alreadyHeld = heldStocks.some(
            (s) => canonicalSymbolKey(s.symbol) === canonicalSymbolKey(newNorm.cleanSymbol)
        );
        if (alreadyHeld) {
            return alert('この銘柄はすでに保有銘柄に登録されています。買い増しする場合は「買った」タブから記録してください。');
        }
        if (!newName.trim() || !newSharesNum || newSharesNum <= 0 || !newPriceNum) {
            return alert('銘柄名・購入株数・取得単価を正しく入力してください。');
        }
        if (newSharesNum > MAX_STOCK_SHARES) {
            return alert(`購入株数は${MAX_STOCK_SHARES.toLocaleString()}株以下で入力してください。`);
        }
        if (newPriceNum > MAX_STOCK_PRICE) {
            return alert('取得単価は10億以下で入力してください。');
        }
        if (newCostJpy === null || !Number.isFinite(newCostJpy) || newCostJpy > MAX_MONEY_JPY) {
            return alert('取引合計金額が上限（10億円）を超えています。入力内容を確認してください。');
        }
        const divParsed = parseOptionalNumber(newDividend);
        if (newDividend.trim() !== '' && (divParsed === null || divParsed < 0 || divParsed > MAX_STOCK_PRICE)) {
            return alert('「1株の年間配当」は0〜10億の数字で入力してください。');
        }
        const exitParsed = parseOptionalPrice(newExit);
        if (newExit.trim() !== '' && exitParsed === null) {
            return alert('「撤退の目安」は0より大きい数字で入力してください。');
        }
        if (newDeductWallet && newCostJpy > availableForStock) {
            const ok = window.confirm(
                `購入金額（${formatJpy(newCostJpy)}）が株に使える待機資金（${formatJpy(availableForStock)}）を超えています（待機残高がマイナスになります）。このまま記録しますか？`
            );
            if (!ok) return;
        }
        const parsedDate = newPurchaseDate.trim() ? normalizePurchaseDate(newPurchaseDate) : '';
        if (newPurchaseDate.trim() && !parsedDate) {
            return alert('保有を始めた日は正しい日付で入力してください。');
        }
        setSubmitting(true);
        try {
            await onSubmitNew({
                symbol: newNorm.cleanSymbol.slice(0, 20),
                name: newName.trim().slice(0, 100),
                shares: newSharesNum,
                avgPrice: newPriceNum,
                dividend: divParsed ?? 0,
                account: (newAccount.trim() || 'NISA成長投資枠').slice(0, 50),
                sector: newSector.trim().slice(0, 50),
                purchaseDate: parsedDate || getTodayJstStr(),
                exitPrice: exitParsed,
                memo: newMemo.trim().slice(0, 500),
                isTarget: newIsTarget,
                strategyFloors: newFloors,
                isUS: newIsUS,
                deductFromWallet: newDeductWallet,
            });
            onClose();
        } catch (err) {
            alert(err instanceof Error ? err.message : '銘柄の登録に失敗しました。');
        } finally {
            setSubmitting(false);
        }
    };

    const totalOf = (shares: number | null, price: number | null) =>
        `$${((shares || 0) * (price || 0)).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        })}`;
    const rateNote = `1ドル ${usdJpy.toFixed(2)}円${isFxFallback ? '（仮の値）' : ''}で計算`;
    const selectedFloors = selectedSellStock?.strategyFloors ?? [];

    return (
        <Dialog title="株の売買を記録" onClose={onClose}>
            <Segmented
                label="売買の種類"
                options={[
                    { id: 'existing', label: '買った' },
                    { id: 'sell', label: '売った' },
                    { id: 'new', label: '新しい銘柄' },
                ]}
                value={mode}
                onChange={setMode}
            />

            {mode === 'existing' && (
                <form onSubmit={submitExisting} className="mt-4 space-y-4">
                    <Field
                        label="買った銘柄"
                        note={
                            selectedBuyStock &&
                            (selectedBuyStock.sheetTarget === 'held'
                                ? `いま${selectedBuyStock.shares}${selectedBuyStock.sharesUnit}、平均の買値 ${formatNativePrice(
                                      selectedBuyStock.avgPrice,
                                      selectedBuyStock.isUS
                                  )}`
                                : '検討から保有に移ります')
                        }
                    >
                        <select className={INPUT} value={buyKey} onChange={(e) => handleBuyStockChange(e.target.value)}>
                            <option value="">選んでください</option>
                            {heldStocks.length > 0 && (
                                <optgroup label="保有">
                                    <StockOptions stocks={heldStocks} sheet="held" />
                                </optgroup>
                            )}
                            {watchStocks.length > 0 && (
                                <optgroup label="検討">
                                    <StockOptions stocks={watchStocks} sheet="watch" />
                                </optgroup>
                            )}
                        </select>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <SharesInput label="株数" value={buyShares} onChange={setBuyShares} />
                        <PriceInput
                            label="1株の値段"
                            isUS={Boolean(selectedBuyStock?.isUS)}
                            value={buyPrice}
                            onChange={setBuyPrice}
                        />
                    </div>
                    <Field label="保有を始めた日">
                        <input type="date" className={INPUT} value={buyDate} onChange={(e) => setBuyDate(e.target.value)} />
                    </Field>
                    <Switch
                        label="待機から支払う"
                        note={`株に使える額 ${formatJpy(availableForStock)}`}
                        checked={buyDeductWallet}
                        onChange={setBuyDeductWallet}
                    />
                    {buyCostJpy !== null && selectedBuyStock && (
                        <Total
                            label="買った金額"
                            amount={buyCostJpy}
                            note={selectedBuyStock.isUS && `${totalOf(buySharesNum, buyPriceNum)}、${rateNote}`}
                        />
                    )}
                    <button type="submit" disabled={submitting} className={`${BUTTON_MAIN} w-full`}>
                        {submitting ? '記録しています' : '買った記録をつける'}
                    </button>
                </form>
            )}

            {mode === 'sell' && (
                <form onSubmit={submitSell} className="mt-4 space-y-4">
                    <Field
                        label="売った銘柄"
                        note={
                            selectedSellStock &&
                            `いま${selectedSellStock.shares}${selectedSellStock.sharesUnit}、平均の買値 ${formatNativePrice(
                                selectedSellStock.avgPrice,
                                selectedSellStock.isUS
                            )}`
                        }
                    >
                        <select
                            className={INPUT}
                            value={sellKey}
                            onChange={(e) => handleSellStockChange(e.target.value)}
                        >
                            <option value="">選んでください</option>
                            <StockOptions stocks={heldStocks} sheet="held" />
                        </select>
                    </Field>
                    {selectedFloors.length > 0 && !selectedFloors.includes('2F') && (
                        <p className="text-sm text-alert">
                            {formatStrategyFloorsShort(selectedFloors)}
                            の銘柄です。原則売らずに持ち続ける決まりなので、売ってよいか確かめてください。
                        </p>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                        <SharesInput label="株数" value={sellShares} onChange={setSellShares} />
                        <PriceInput
                            label="1株の値段"
                            isUS={Boolean(selectedSellStock?.isUS)}
                            value={sellPrice}
                            onChange={setSellPrice}
                        />
                    </div>
                    {selectedSellStock && (
                        <button
                            type="button"
                            onClick={() => setSellShares(String(selectedSellStock.shares))}
                            className={`${TEXT_BUTTON} !-mt-1`}
                        >
                            全部（{selectedSellStock.shares}
                            {selectedSellStock.sharesUnit}）を売った
                        </button>
                    )}
                    <Switch label="代金を待機に戻す" checked={sellReturnWallet} onChange={setSellReturnWallet} />
                    {sellProceedsJpy !== null && sellProfitJpy !== null && selectedSellStock && (
                        <Total
                            label="売った金額"
                            amount={sellProceedsJpy}
                            note={`損益 ${sellProfitJpy < 0 ? '−' : '+'}${Math.abs(sellProfitJpy).toLocaleString('ja-JP')}円${
                                selectedSellStock.isUS ? `、${rateNote}` : ''
                            }`}
                        />
                    )}
                    <button type="submit" disabled={submitting} className={`${BUTTON_MAIN} w-full`}>
                        {submitting ? '記録しています' : '売った記録をつける'}
                    </button>
                </form>
            )}

            {mode === 'new' && (
                <form onSubmit={submitNew} className="mt-4 space-y-4">
                    <p className="text-[13px] text-sub">
                        検討中の銘柄を買ったときは「買った」から選ぶと、買いたい値段の範囲を引き継げます。
                    </p>
                    <Segmented
                        label="市場"
                        options={MARKET_OPTIONS}
                        value={newIsUS ? 'US' : 'JP'}
                        onChange={setNewMarket}
                    />
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={newIsUS ? 'ティッカー' : '証券コード'}>
                            <input
                                type="text"
                                required
                                maxLength={20}
                                autoCapitalize="characters"
                                className={`${INPUT} uppercase placeholder:normal-case`}
                                placeholder={newIsUS ? '例：VYM' : '例：2337'}
                                value={newSymbol}
                                onChange={(e) => {
                                    const next = e.target.value.slice(0, 20);
                                    setNewSymbol(next);
                                    const n = normalizeSymbolInput(next, newMarket);
                                    if (n.isValid && n.market !== 'UNKNOWN') setNewMarket(n.market);
                                }}
                            />
                        </Field>
                        <Field label="銘柄名">
                            <input
                                type="text"
                                required
                                maxLength={100}
                                className={INPUT}
                                value={newName}
                                onChange={(e) => setNewName(e.target.value.slice(0, 100))}
                            />
                        </Field>
                        <SharesInput label="株数" value={newShares} onChange={setNewShares} />
                        <PriceInput label="1株の値段" isUS={newIsUS} value={newPrice} onChange={setNewPrice} />
                        <Field label="保有を始めた日" className="col-span-2">
                            <input
                                type="date"
                                className={INPUT}
                                value={newPurchaseDate}
                                onChange={(e) => setNewPurchaseDate(e.target.value)}
                            />
                        </Field>
                        <Field label="口座" className="col-span-2">
                            <input
                                type="text"
                                maxLength={50}
                                className={INPUT}
                                value={newAccount}
                                onChange={(e) => setNewAccount(e.target.value.slice(0, 50))}
                            />
                        </Field>
                    </div>
                    <Switch
                        label="待機から支払う"
                        note="すでに持っている株を登録するだけなら、オフにします"
                        checked={newDeductWallet}
                        onChange={setNewDeductWallet}
                    />
                    <Switch
                        label="買い増しの対象にする"
                        note="下がったときに、買い時をお知らせします"
                        checked={newIsTarget}
                        onChange={setNewIsTarget}
                    />
                    <details>
                        <summary className={SUMMARY}>役割や配当なども入れる</summary>
                        <div className="space-y-4 pt-1">
                            <FloorSelector value={newFloors} onChange={setNewFloors} />
                            <div className="grid grid-cols-2 gap-3">
                                <PriceInput
                                    label="1株の年間配当"
                                    isUS={newIsUS}
                                    isOptional
                                    value={newDividend}
                                    onChange={setNewDividend}
                                />
                                <PriceInput
                                    label="撤退の目安"
                                    isUS={newIsUS}
                                    isOptional
                                    value={newExit}
                                    onChange={setNewExit}
                                />
                            </div>
                            <SectorInput value={newSector} onChange={setNewSector} />
                            <Field label="メモ">
                                <input
                                    type="text"
                                    maxLength={500}
                                    className={INPUT}
                                    value={newMemo}
                                    onChange={(e) => setNewMemo(e.target.value.slice(0, 500))}
                                />
                            </Field>
                        </div>
                    </details>
                    {newCostJpy !== null && (
                        <Total
                            label="買った金額"
                            amount={newCostJpy}
                            note={newIsUS && `${totalOf(newSharesNum, newPriceNum)}、${rateNote}`}
                        />
                    )}
                    <button type="submit" disabled={submitting} className={`${BUTTON_MAIN} w-full`}>
                        {submitting ? '登録しています' : '保有に追加'}
                    </button>
                </form>
            )}
        </Dialog>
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
        if (!Number.isFinite(amountJpy) || amountJpy <= 0) {
            return alert('有効な配当金額を入力してください。');
        }
        if (amountJpy > MAX_MONEY_JPY) {
            return alert('配当金額は10億円以下で入力してください。');
        }
        const normDate = normalizePurchaseDate(date);
        if (!normDate) {
            return alert('受け取った日は正しい日付で入力してください。');
        }
        const autoMemo = (
            pickedStock
                ? `${pickedStock.name} (${pickedStock.symbol}) 配当金${
                      currency === 'USD' ? ` ($${parsedNum})` : ''
                  }${memo.trim() ? ` - ${memo.trim()}` : ''}`
                : memo.trim() || '株式配当金'
        ).slice(0, 200);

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
        } catch (err) {
            alert(err instanceof Error ? err.message : '配当金の記録に失敗しました。');
        } finally {
            setSubmitting(false);
        }
    };

    const investPart = distMode === 'invest100' ? amountJpy : Math.floor(amountJpy * (investRatio / 100));
    const otherPart = amountJpy - investPart;

    const otherName = otherTarget === 'defense' ? '備え' : '取り置き';

    return (
        <Dialog title="配当金を記録" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <Field label="銘柄">
                    <select
                        className={INPUT}
                        value={selectedStockId}
                        onChange={(e) => handleSelectStock(e.target.value)}
                    >
                        <option value="">決めない（まとめて記録）</option>
                        {heldStocks.map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.name}（{s.symbol}）
                            </option>
                        ))}
                    </select>
                </Field>
                <Segmented
                    label="受け取った通貨"
                    options={[
                        { id: 'JPY', label: '円' },
                        { id: 'USD', label: 'ドル' },
                    ]}
                    value={currency}
                    onChange={setCurrency}
                />
                <PriceInput
                    label="受け取った額"
                    isUS={currency === 'USD'}
                    value={rawAmount}
                    onChange={setRawAmount}
                />
                <Field label="受け取った日">
                    <input type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="メモ">
                    <input
                        type="text"
                        maxLength={200}
                        className={INPUT}
                        placeholder="例：6月の権利分"
                        value={memo}
                        onChange={(e) => setMemo(e.target.value.slice(0, 200))}
                    />
                </Field>
                <Segmented
                    label="配当金の分け方"
                    options={[
                        { id: 'invest100', label: 'すべて待機へ' },
                        { id: 'split', label: '一部を分ける' },
                    ]}
                    value={distMode}
                    onChange={setDistMode}
                />
                {distMode === 'split' && (
                    <>
                        <Segmented
                            label="残りの行き先"
                            options={[
                                { id: 'target', label: '残りは取り置き' },
                                { id: 'defense', label: '残りは備え' },
                            ]}
                            value={otherTarget}
                            onChange={setOtherTarget}
                        />
                        <SplitSlider
                            label="配当金を待機に入れる割合"
                            left="待機"
                            right={otherName}
                            value={investRatio}
                            onChange={setInvestRatio}
                        />
                    </>
                )}
                {amountJpy > 0 && (
                    <Total
                        label="受け取った合計"
                        amount={amountJpy}
                        note={[
                            distMode === 'split' &&
                                `待機に ${investPart.toLocaleString('ja-JP')}円、${otherName}に ${otherPart.toLocaleString('ja-JP')}円`,
                            currency === 'USD' && `1ドル ${usdJpy.toFixed(2)}円で計算`,
                        ]
                            .filter(Boolean)
                            .join('。')}
                    />
                )}
                <button type="submit" disabled={submitting} className={`${BUTTON_MAIN} w-full`}>
                    {submitting ? '記録しています' : '配当金を記録'}
                </button>
            </form>
        </Dialog>
    );
};
