import React, { useState } from 'react';
import { ReserveMove, formatYen, previewReserveMove, reserveMonths } from '@/lib/wallets';
import { Icon } from '../icons';

type ReserveCardProps = {
    reserve: number;
    investCash: number;
    /** 生活費と特別費を合わせた1か月分 */
    monthlyExpense: number;
    /** 保存できたら true を返す */
    onMove: (move: ReserveMove) => Promise<boolean>;
    onOpenGuide: () => void;
};

const LINE_INPUT = 'w-full border-b border-reserve-fill bg-transparent outline-offset-[-2px] placeholder:text-reserve-on/50';

export const ReserveCard: React.FC<ReserveCardProps> = ({
    reserve,
    investCash,
    monthlyExpense,
    onMove,
    onOpenGuide,
}) => {
    const [mode, setMode] = useState<ReserveMove['mode'] | null>(null);
    const [amount, setAmount] = useState('');
    const [memo, setMemo] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [source, setSource] = useState<ReserveMove['source']>('outside');

    const months = reserveMonths(reserve, monthlyExpense);
    const level = monthlyExpense > 0 ? Math.max(0, Math.min(100, (reserve / (monthlyExpense * 6)) * 100)) : 0;
    const move: ReserveMove | null =
        mode === null ? null : { mode, amount: Math.floor(Number(amount) || 0), memo, source };
    const preview = move && previewReserveMove(move, { reserve, investCash, monthlyExpense });

    const start = (next: ReserveMove['mode']) => {
        setMode(next);
        setAmount('');
        setMemo('');
        setSource('outside');
    };

    // 二重に押して2回記録されるのを防ぐ
    const submit = async () => {
        if (!move || isSaving) return;
        setIsSaving(true);
        const isSaved = await onMove(move);
        setIsSaving(false);
        if (isSaved) setMode(null);
    };

    return (
        <section id="reserve" className="rounded-[22px] bg-reserve p-[18px] text-reserve-on">
            <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <Icon name="shield" size={22} />
                    備え
                </h2>
                <span className="text-[26px] font-bold tracking-tight">{formatYen(reserve)}</span>
            </div>
            <p className="text-[13px]">もしものためのお金です。投資には使いません</p>

            {months === null ? (
                <p className="mt-3.5 text-sm">毎月の予算を設定すると、何か月分の備えかがわかります</p>
            ) : (
                <>
                    <p className="mt-3.5 text-xl font-bold">{months.toFixed(1)}か月分</p>
                    <div
                        role="img"
                        aria-label={`6か月分の目安に対して${Math.floor(level)}%`}
                        className="relative mt-2 h-3 rounded-full bg-reserve-track"
                    >
                        <span
                            className="absolute inset-y-0 left-0 rounded-full bg-reserve-fill"
                            style={{ width: `${level}%` }}
                        />
                        <span className="absolute -inset-y-1 left-1/2 w-0.5 bg-reserve-on" />
                    </div>
                    <div className="relative mt-2 flex justify-end text-xs">
                        <span className="absolute left-1/2 -translate-x-1/2">3か月 安心</span>
                        <span>6か月 盤石</span>
                    </div>
                </>
            )}

            {mode === null ? (
                <>
                    <div className="mt-3.5 flex gap-2">
                        <button
                            type="button"
                            onClick={() => start('deposit')}
                            className="h-[46px] flex-1 rounded-full bg-reserve-on text-[15px] font-bold text-reserve"
                        >
                            備えに入れる
                        </button>
                        <button
                            type="button"
                            onClick={() => start('withdraw')}
                            className="h-[46px] flex-1 rounded-full border border-reserve-on text-[15px] font-bold"
                        >
                            取り崩す
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={onOpenGuide}
                        className="-mb-2 mt-1 h-11 text-[13px] underline underline-offset-4"
                    >
                        備えの目安について
                    </button>
                </>
            ) : (
                <div className="mt-4 border-t border-reserve-track pt-3.5">
                    {mode === 'deposit' && (
                        <fieldset className="mb-4">
                            <legend className="text-sm font-bold">どこから入れますか</legend>
                            <div className="mt-2 flex flex-col gap-2">
                                {(
                                    [
                                        ['outside', '新しいお金を入れる', 'ボーナスなど。3つの財布は減りません'],
                                        ['investCash', '投資の待機から移す', `いま${formatYen(investCash)}あります`],
                                    ] as const
                                ).map(([value, label, note]) => (
                                    <label
                                        key={value}
                                        className={`flex min-h-[54px] cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2 has-focus-visible:outline-3 has-focus-visible:outline-free-strong ${
                                            source === value ? 'border-reserve-on bg-reserve-track' : 'border-reserve-track'
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="reserve-source"
                                            checked={source === value}
                                            onChange={() => setSource(value)}
                                            className="h-5 w-5 shrink-0 accent-reserve-fill"
                                        />
                                        <span>
                                            <span className="block text-[15px] font-bold">{label}</span>
                                            <span className="block text-[13px]">{note}</span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    )}
                    <label className="block text-sm font-bold">
                        {mode === 'deposit' ? 'メモ' : '何に使いますか'}
                        <input
                            type="text"
                            maxLength={200}
                            value={memo}
                            onChange={(e) => setMemo(e.target.value.slice(0, 200))}
                            placeholder={mode === 'deposit' ? '例：冬のボーナス' : '例：入院費'}
                            className={`${LINE_INPUT} h-[46px] text-base font-normal`}
                        />
                    </label>
                    <label className="mt-3.5 block text-sm font-bold">
                        {mode === 'deposit' ? '入れる金額' : '取り崩す金額'}
                        <span className="flex items-center gap-1 text-2xl">
                            ¥
                            <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={1000000000}
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder="0"
                                className={`${LINE_INPUT} h-12 min-w-0 flex-1 text-2xl font-bold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                            />
                        </span>
                    </label>
                    <p role="status" className="mt-3 min-h-[22px] text-sm">
                        {preview?.message}
                    </p>
                    <div className="mt-3 flex gap-2">
                        <button
                            type="button"
                            onClick={() => setMode(null)}
                            className="h-[46px] flex-1 rounded-full border border-reserve-on text-[15px] font-bold"
                        >
                            やめる
                        </button>
                        <button
                            type="button"
                            disabled={!preview?.canSubmit || isSaving}
                            onClick={submit}
                            className="h-[46px] flex-1 rounded-full bg-reserve-on text-[15px] font-bold text-reserve disabled:opacity-50"
                        >
                            {mode === 'deposit' ? '備えに入れる' : '取り崩す'}
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
};
