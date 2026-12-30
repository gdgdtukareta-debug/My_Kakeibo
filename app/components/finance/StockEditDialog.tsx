import React, { useState } from 'react';
import { EnrichedStock, StockSheetTarget, StrategyFloor } from '@/app/types';
import { normalizePurchaseDate, parseStrategyFloors } from '@/lib/financeUtils';
import { BUTTON_MAIN, Dialog, Field, INPUT } from '../ui';
import { SectorInput, StockFields, StockForm, StockNumbers, readStockNumbers } from './StockFields';

export type StockEdit = StockNumbers & {
    name: string;
    sector: string;
    /** 保有株だけが持つ */
    purchaseDate?: string;
    memo: string;
    strategyFloors: StrategyFloor[];
};

const toText = (value: number | null) => (value ? String(value) : '');

const toForm = (stock: EnrichedStock): StockForm => ({
    name: stock.name,
    sector: stock.sector,
    exitPrice: toText(stock.exitPrice),
    floors: parseStrategyFloors(stock.strategyFloors),
    probeLow: toText(stock.probeLow),
    probeHigh: toText(stock.probeHigh),
    coreLow: toText(stock.coreLow),
    coreHigh: toText(stock.coreHigh),
    dividend: toText(stock.dividend),
    memo: stock.memo,
});

export const StockEditDialog = ({
    stock,
    onSave,
    onDelete,
    onClose,
}: {
    stock: EnrichedStock;
    onSave: (stockId: string, sheetTarget: StockSheetTarget, edit: StockEdit) => Promise<void>;
    onDelete?: React.ReactNode;
    onClose: () => void;
}) => {
    const [form, setForm] = useState(() => toForm(stock));
    const [purchaseDate, setPurchaseDate] = useState(stock.purchaseDate);
    const [error, setError] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const isHeld = stock.sheetTarget === 'held';
    const update = (patch: Partial<StockForm>) => setForm((prev) => ({ ...prev, ...patch }));

    const save = async () => {
        const numbers = readStockNumbers(form);
        if (typeof numbers === 'string') return setError(numbers);
        const date = purchaseDate.trim() ? normalizePurchaseDate(purchaseDate) : '';
        if (isHeld && purchaseDate.trim() && !date) return setError('購入日を正しい日付で入れてください');

        setError('');
        setIsSaving(true);
        try {
            await onSave(stock.id, stock.sheetTarget, {
                ...numbers,
                name: (form.name.trim() || stock.name).slice(0, 100),
                sector: form.sector.trim().slice(0, 50),
                purchaseDate: isHeld ? date : undefined,
                memo: form.memo.trim().slice(0, 500),
                strategyFloors: form.floors,
            });
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : '保存に失敗しました。通信環境を確認してください。');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Dialog title={`${stock.name}を編集`} onClose={onClose}>
            <div className="space-y-4">
                <Field label="銘柄名">
                    <input
                        type="text"
                        maxLength={100}
                        className={INPUT}
                        value={form.name}
                        onChange={(e) => update({ name: e.target.value.slice(0, 100) })}
                    />
                </Field>
                <StockFields form={form} onChange={update} isUS={stock.isUS} quote={stock.isPriceError ? null : stock} />
                <SectorInput value={form.sector} onChange={(sector) => update({ sector })} />
                {isHeld && (
                    <Field label="購入日">
                        <input
                            type="date"
                            className={INPUT}
                            value={purchaseDate}
                            onChange={(e) => setPurchaseDate(e.target.value)}
                        />
                    </Field>
                )}
                {error && (
                    <p role="alert" className="text-sm text-alert">
                        {error}
                    </p>
                )}
                <button type="button" disabled={isSaving} onClick={save} className={`${BUTTON_MAIN} w-full`}>
                    {isSaving ? '保存しています' : '保存する'}
                </button>
                {onDelete}
            </div>
        </Dialog>
    );
};
