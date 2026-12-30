import React, { useId } from 'react';
import { EnrichedStock, StrategyFloor } from '@/app/types';
import { MAX_STOCK_PRICE, SECTOR_OPTIONS, parseOptionalNumber, parseOptionalPrice } from '@/lib/financeUtils';
import { Field, INPUT } from '../ui';
import { FloorSelector } from './FloorSelector';
import { ZoneBar } from './ZoneBar';

/** 入力中の値。数字の欄も、途中の状態を保つため文字のまま持つ */
export type StockForm = {
    name: string;
    sector: string;
    exitPrice: string;
    floors: StrategyFloor[];
    probeLow: string;
    probeHigh: string;
    coreLow: string;
    coreHigh: string;
    dividend: string;
    memo: string;
};

export const EMPTY_STOCK_FORM: StockForm = {
    name: '',
    sector: '',
    exitPrice: '',
    floors: [],
    probeLow: '',
    probeHigh: '',
    coreLow: '',
    coreHigh: '',
    dividend: '',
    memo: '',
};

const NUMBER_LABELS = {
    probeLow: '打診買いの下限',
    probeHigh: '打診買いの上限',
    coreLow: '本命の下限',
    coreHigh: '本命の上限',
    dividend: '1株の年間配当',
    exitPrice: '撤退の目安',
} as const;

type NumberKey = keyof typeof NUMBER_LABELS;

export type StockNumbers = Record<Exclude<NumberKey, 'dividend'>, number | null> & { dividend: number };

/** 数字の欄を読み取る。直すところがあれば、その説明を文字列で返す */
export function readStockNumbers(form: StockForm): StockNumbers | string {
    const read = {} as Record<NumberKey, number | null>;
    for (const key of Object.keys(NUMBER_LABELS) as NumberKey[]) {
        const value = parseOptionalNumber(form[key]);
        if (form[key].trim() !== '' && value === null) return `「${NUMBER_LABELS[key]}」は数字で入れてください`;
        if (value !== null && value < 0) return `「${NUMBER_LABELS[key]}」は0以上で入れてください`;
        if (value !== null && value > MAX_STOCK_PRICE) return `「${NUMBER_LABELS[key]}」は10億以下で入れてください`;
        read[key] = value || null;
    }
    return { ...read, dividend: read.dividend ?? 0 };
}

export const SectorInput = ({ value, onChange }: { value: string; onChange: (next: string) => void }) => {
    const listId = useId();
    return (
        <Field label="業種">
            <input
                type="text"
                list={listId}
                maxLength={50}
                className={INPUT}
                placeholder="例：銀行業"
                value={value}
                onChange={(e) => onChange(e.target.value.slice(0, 50))}
            />
            <datalist id={listId}>
                {SECTOR_OPTIONS.map((sector) => (
                    <option key={sector} value={sector} />
                ))}
            </datalist>
        </Field>
    );
};

export const StockFields = ({
    form,
    onChange,
    isUS,
    quote,
}: {
    form: StockForm;
    onChange: (patch: Partial<StockForm>) => void;
    isUS: boolean;
    quote: Pick<EnrichedStock, 'currentPrice' | 'week52Low' | 'week52High'> | null;
}) => {
    const unit = isUS ? 'ドル' : '円';
    const probeLow = parseOptionalPrice(form.probeLow);
    const probeHigh = parseOptionalPrice(form.probeHigh);
    const coreLow = parseOptionalPrice(form.coreLow);
    const coreHigh = parseOptionalPrice(form.coreHigh);
    const dividend = parseOptionalNumber(form.dividend) ?? 0;
    const yieldAt = (price: number | null | undefined) =>
        dividend > 0 && price ? `${((dividend / price) * 100).toFixed(2)}%` : null;
    const yields = [
        ['いまの株価', yieldAt(quote?.currentPrice)],
        ['打診買い', yieldAt(probeHigh ?? probeLow)],
        ['本命', yieldAt(coreHigh ?? coreLow)],
    ].filter(([, value]) => value !== null);

    const priceInput = (key: NumberKey, label: string) => (
        <input
            type="text"
            inputMode="decimal"
            maxLength={30}
            aria-label={NUMBER_LABELS[key]}
            className={INPUT}
            placeholder={label}
            value={form[key]}
            onChange={(e) => onChange({ [key]: e.target.value.slice(0, 30) })}
        />
    );

    return (
        <>
            <FloorSelector value={form.floors} onChange={(floors) => onChange({ floors })} />

            <fieldset>
                <legend className="mb-1 text-[13px] text-sub">買いたい値段の範囲（{unit}）</legend>
                {(
                    [
                        ['打診', 'bg-invest-fill', 'probeLow', 'probeHigh'],
                        ['本命', 'bg-invest-stock', 'coreLow', 'coreHigh'],
                    ] as const
                ).map(([name, color, low, high]) => (
                    <div
                        key={name}
                        className="mb-2 grid grid-cols-[52px_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"
                    >
                        <span className="flex items-center gap-1.5 text-sm">
                            <span aria-hidden="true" className={`h-3 w-3 rounded ${color}`} />
                            {name}
                        </span>
                        {priceInput(low, '下限')}
                        <span aria-hidden="true">〜</span>
                        {priceInput(high, '上限')}
                    </div>
                ))}
                {quote && quote.currentPrice > 0 && (
                    <div className="pt-2">
                        <ZoneBar
                            isUS={isUS}
                            isPriceError={false}
                            {...quote}
                            probeZone={{
                                low: probeLow,
                                high: probeHigh,
                                effLow: probeLow ?? probeHigh,
                                effHigh: probeHigh ?? probeLow,
                            }}
                            coreZone={{
                                low: coreLow,
                                high: coreHigh,
                                effLow: coreLow ?? coreHigh,
                                effHigh: coreHigh ?? coreLow,
                            }}
                        />
                    </div>
                )}
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
                <Field label={`撤退の目安（${unit}）`}>{priceInput('exitPrice', isUS ? '例：95.00' : '例：2700')}</Field>
                <Field label={`1株の年間配当（${unit}）`}>{priceInput('dividend', isUS ? '例：3.48' : '例：64')}</Field>
            </div>
            {yields.length > 0 && (
                <p className="text-[13px] text-sub">
                    買ったときの利回り：{yields.map(([name, value]) => `${name} ${value}`).join('、')}
                </p>
            )}

            <Field label="メモ">
                <textarea
                    rows={2}
                    maxLength={500}
                    className="w-full rounded-xl bg-field px-3 py-2.5 text-base text-foreground placeholder:text-sub/70"
                    placeholder="例：利回り3.5%を超えたら買う"
                    value={form.memo}
                    onChange={(e) => onChange({ memo: e.target.value.slice(0, 500) })}
                />
            </Field>
        </>
    );
};
