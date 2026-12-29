import React from 'react';
import { WalletId, categoryLabel, describeInputDate } from '@/lib/wallets';
import { WALLET_STYLES } from './walletStyles';

type RecordFormProps = {
    wallet: WalletId;
    categories: string[];
    category: string;
    onSelectCategory: (category: string) => void;
    amount: string;
    onChangeAmount: (amount: string) => void;
    date: string;
    onChangeDate: (date: string) => void;
    memo: string;
    onChangeMemo: (memo: string) => void;
    actionLabel: string;
    onSubmit: () => void;
    /** Tactics Mode のときだけ、選んだ領域の説明を開けるようにする */
    onOpenGuide?: () => void;
};

export const RecordForm: React.FC<RecordFormProps> = ({
    wallet,
    categories,
    category,
    onSelectCategory,
    amount,
    onChangeAmount,
    date,
    onChangeDate,
    memo,
    onChangeMemo,
    actionLabel,
    onSubmit,
    onOpenGuide,
}) => {
    const style = WALLET_STYLES[wallet];

    return (
        <section aria-label="記録する" className="pt-1">
            <div className={`flex items-center gap-1.5 border-b-2 ${style.line}`}>
                <label htmlFor="record-amount" className="text-2xl font-bold">
                    ¥
                </label>
                <input
                    id="record-amount"
                    aria-label="金額"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000000000}
                    placeholder="0"
                    value={amount}
                    onChange={(e) => onChangeAmount(e.target.value)}
                    className="h-14 min-w-0 flex-1 bg-transparent text-4xl font-bold outline-offset-[-2px] [appearance:textfield] placeholder:text-foreground/40 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {/* 見た目は「今日 12/29」、操作は端末標準の日付選択 */}
                <span className="relative flex h-11 shrink-0 items-center rounded-lg px-1 text-[15px] text-sub focus-within:outline-3 focus-within:outline-free-strong">
                    <span aria-hidden="true">{describeInputDate(date, new Date())}</span>
                    <input
                        type="date"
                        aria-label="日付"
                        value={date}
                        onChange={(e) => onChangeDate(e.target.value)}
                        onClick={(e) => {
                            try {
                                e.currentTarget.showPicker();
                            } catch {
                                // 対応していないブラウザでは、標準の動作に任せる
                            }
                        }}
                        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
                    />
                </span>
            </div>

            <div role="group" aria-label="カテゴリ" className="flex flex-wrap gap-2 pt-3.5">
                {categories.map((cat) => {
                    const isSelected = cat === category;
                    return (
                        <button
                            key={cat}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => onSelectCategory(cat)}
                            className={`h-11 rounded-full px-[13px] text-[15px] ${
                                isSelected ? `${style.fill} font-bold` : 'bg-field'
                            }`}
                        >
                            {categoryLabel(cat)}
                        </button>
                    );
                })}
                {onOpenGuide && (
                    <button
                        type="button"
                        onClick={onOpenGuide}
                        className="h-11 rounded-full px-2 text-[13px] text-sub underline underline-offset-4"
                    >
                        この分類の説明
                    </button>
                )}
            </div>

            <input
                type="text"
                aria-label="メモ"
                placeholder="メモ"
                maxLength={200}
                value={memo}
                onChange={(e) => onChangeMemo(e.target.value.slice(0, 200))}
                className="mt-1.5 h-12 w-full border-b border-line bg-transparent px-0.5 text-base outline-offset-[-2px] placeholder:text-sub"
            />

            <button
                type="button"
                onClick={onSubmit}
                className={`mt-4 h-[54px] w-full rounded-full text-base font-bold transition-[background-color,transform] active:scale-[0.98] motion-reduce:transition-none ${style.button}`}
            >
                {actionLabel}
            </button>
        </section>
    );
};
