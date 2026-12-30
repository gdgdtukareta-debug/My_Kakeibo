import React, { useEffect, useRef, useState } from 'react';
import { EnrichedStock, StockSheetTarget } from '@/app/types';
import { STRATEGY_FLOORS, formatJpy, formatNativePrice, formatPct, splitMemoUrls } from '@/lib/financeUtils';
import { stockReason } from '@/lib/stockDisplay';
import { Icon } from '../icons';
import { Switch } from '../ui';
import { StockEdit, StockEditDialog } from './StockEditDialog';
import { ZoneBar } from './ZoneBar';

type StockCardProps = {
    stock: EnrichedStock;
    onSaveEdit: (stockId: string, sheetTarget: StockSheetTarget, edit: StockEdit) => Promise<void>;
    onDelete: (stockId: string, sheetTarget: StockSheetTarget) => Promise<void>;
    onBuy: (stock: EnrichedStock) => void;
    onSell: (stockId: string, presetShares?: number) => void;
    onToggleTarget: (stockId: string, nextVal: boolean) => Promise<void>;
    onPromote1F: (stockId: string) => Promise<void>;
    onMoveToWatch: (stockId: string) => Promise<void>;
};

const PILL = 'min-h-11 rounded-full px-[18px] text-[15px] font-bold';
const PILL_MAIN = `${PILL} bg-action text-action-on`;
const PILL_SUB = `${PILL} border border-foreground`;

const signed = (value: number, text: string) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
const signedYen = (value: number) => signed(value, Math.abs(Math.round(value)).toLocaleString('ja-JP'));
const signedPercent = (value: number, digits = 1) => signed(value, `${Math.abs(value).toFixed(digits)}%`);
const toneOf = (value: number) => (value < 0 ? 'text-alert' : '');

const MemoText = ({ text }: { text: string }) => (
    <>
        {splitMemoUrls(text).map((part, index) => {
            if (part.type !== 'url') return <React.Fragment key={index}>{part.value}</React.Fragment>;
            let host = '';
            try {
                host = new URL(part.value).hostname;
            } catch {
                return <React.Fragment key={index}>{part.value}</React.Fragment>;
            }
            return (
                <a
                    key={index}
                    href={part.value}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                        const ok = window.confirm(
                            `外部サイト（${host}）を新しいタブで開きますか？\n\n${part.value}`
                        );
                        if (!ok) e.preventDefault();
                    }}
                    className="break-all underline underline-offset-4"
                >
                    {part.value}
                </a>
            );
        })}
    </>
);

const Fact = ({ label, note, children }: { label: string; note?: React.ReactNode; children: React.ReactNode }) => (
    <div className="min-w-0">
        <dt className="text-[13px] text-sub">{label}</dt>
        <dd>
            <b className="break-words">{children}</b>
            {note && <span className="block text-[13px] text-sub">{note}</span>}
        </dd>
    </div>
);

/** 配当利回りが、その階の目安に届いているか */
const yieldNotes = (stock: EnrichedStock): string[] => {
    const y = stock.dividendYield;
    if (!(stock.dividend > 0) || !(y > 0)) return [];
    const notes: string[] = [];
    if (stock.strategyFloors.includes('1F')) {
        notes.push(y >= 3.5 ? '1階の目安3.5%以上' : y >= 3 ? '1階の目安3.0%以上' : '1階の目安3.0%に届いていません');
    }
    if (stock.strategyFloors.includes('2F')) {
        notes.push(
            y >= 4.5
                ? '2階としては高すぎるため、減配に注意'
                : y >= 3.8
                ? '2階の目安3.8%以上'
                : y >= 3.3
                ? '2階の特例（3.3〜3.7%）の範囲'
                : '2階の目安3.8%に届いていません'
        );
    }
    if (stock.strategyFloors.includes('3F')) notes.push('3階は優待と合わせて3.5%以上が目安');
    return notes;
};

const PROMOTE_CHECKS = [
    '他社に負けない強みがある',
    '借金が多すぎず、お金の面で安心できる',
    '配当を大事にしている',
    '事業が先細りする心配がない',
];

/** 保有株について、いま考えるとよいこと */
const HeldAdvice = ({
    stock: s,
    onSell,
    onPromote1F,
}: Pick<StockCardProps, 'stock' | 'onSell' | 'onPromote1F'>) => {
    const isGrowth = s.strategyFloors.includes('2F');
    const half = Math.floor(s.shares / 2);
    return (
        <>
            {s.isBelowExitPrice && (
                <div className="rounded-[18px] border border-alert p-4">
                    <p className="text-sm">
                        撤退の目安 {formatNativePrice(s.exitPrice, s.isUS)} 以下です。業績と、持ち続ける理由を見直しましょう。
                    </p>
                    <button type="button" onClick={() => onSell(s.id, s.shares)} className={`${PILL_SUB} mt-3`}>
                        全部売る
                    </button>
                </div>
            )}

            {isGrowth && s.isPlus20FromAvg && (
                <div className="space-y-4 rounded-[18px] bg-invest-soft p-4 text-sm">
                    <fieldset>
                        <legend className="font-bold">すべて当てはまるなら、1階に上げる</legend>
                        <div className="my-1">
                            {PROMOTE_CHECKS.map((check) => (
                                <label key={check} className="flex min-h-11 items-center gap-2.5">
                                    <input type="checkbox" className="h-5 w-5 shrink-0 accent-action" />
                                    {check}
                                </label>
                            ))}
                        </div>
                        <button type="button" onClick={() => onPromote1F(s.id)} className={PILL_SUB}>
                            1階（永久保有）に上げる
                        </button>
                    </fieldset>
                    <div>
                        <p className="font-bold">当てはまらないなら、利益を確定する</p>
                        <p className="mt-1">
                            {s.shares >= 2
                                ? `半分の${half}株を売って待機に戻し、残りは持ち続けるのが基本です。`
                                : `${s.shares}株なので半分にできません。全部売るか、持ち続けるかを決めましょう。`}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {s.shares >= 2 && (
                                <button type="button" onClick={() => onSell(s.id, half)} className={PILL_SUB}>
                                    半分売る（{half}株）
                                </button>
                            )}
                            <button type="button" onClick={() => onSell(s.id, s.shares)} className={PILL_SUB}>
                                全部売る
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isGrowth && !s.isPlus20FromAvg && !s.isPriceError && s.avgPrice > 0 && s.dropFromAvg >= 15 && (
                <p className="text-sm">
                    出口の目安+20%まで、あと{Math.max(0.1, 20 - s.rawDropFromAvg).toFixed(1)}%です。
                </p>
            )}

            {isGrowth && s.isOver3Years && (
                <p className="text-sm">
                    {s.purchaseDate}に買ってから{s.holdingLabel}たちました。持ち続けるか、ほかの銘柄に入れ替えるかを見直しましょう。
                </p>
            )}

            {s.strategyFloors.includes('1F') && !isGrowth && s.isPlus20FromAvg && (
                <p className="text-sm">1階の銘柄なので、値上がりしても原則売らずに持ち続けます。</p>
            )}

            {s.strategyFloors.includes('3F') && (
                <div className="text-sm">
                    <p>
                        {s.shares >= 100
                            ? '株主優待の100株に届いています。'
                            : `株主優待の100株まで、あと${100 - s.shares}株です。`}
                    </p>
                    {s.shares < 100 && (
                        <div aria-hidden="true" className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-field">
                            <div className="h-full bg-invest-stock" style={{ width: `${s.shares}%` }} />
                        </div>
                    )}
                </div>
            )}
        </>
    );
};

export const StockCard: React.FC<StockCardProps> = ({
    stock: s,
    onSaveEdit,
    onDelete,
    onBuy,
    onSell,
    onToggleTarget,
    onPromote1F,
    onMoveToWatch,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(
        () => () => {
            if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        },
        []
    );

    const run = async (action: () => Promise<void>) => {
        setIsBusy(true);
        try {
            await action();
        } finally {
            setIsBusy(false);
        }
    };

    // 押し間違いで消えないよう、4秒以内の2回目で消す
    const handleDelete = () => {
        if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        if (isConfirmingDelete) {
            setIsConfirmingDelete(false);
            void run(() => onDelete(s.id, s.sheetTarget));
            return;
        }
        setIsConfirmingDelete(true);
        deleteTimerRef.current = setTimeout(() => setIsConfirmingDelete(false), 4000);
    };

    const isHeld = s.sheetTarget === 'held';
    const us = s.isUS;
    const hasPrice = !s.isPriceError && s.currentPrice > 0;
    const change = Number(s.priceChangePercent) || 0;
    const changeNote = hasPrice ? `前日比 ${signedPercent(change)}` : undefined;
    const priceText = hasPrice ? formatNativePrice(s.currentPrice, us) : '—';
    const floorNames = s.strategyFloors
        .map((f) => `${STRATEGY_FLOORS[f].floorNum} ${STRATEGY_FLOORS[f].shortName}`)
        .join('、');

    const deleteButton = (label: string) => (
        <button type="button" onClick={handleDelete} className="min-h-11 px-2 text-sm font-bold text-alert">
            {isConfirmingDelete ? 'もう一度押すと消えます' : label}
        </button>
    );

    return (
        <article className={`border-b border-line ${isBusy ? 'pointer-events-none opacity-60' : ''}`} aria-busy={isBusy}>
            <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setIsOpen((prev) => !prev)}
                className="grid min-h-[68px] w-full grid-cols-[minmax(0,1fr)_auto_18px] items-center gap-2.5 py-2 text-left"
            >
                <span>
                    <b className="break-words">{s.name}</b>
                    <span className="block text-[13px] text-sub">{stockReason(s)}</span>
                </span>
                <span className="text-right">
                    <b className="text-[17px]">
                        {isHeld ? Math.round(s.valuationJpy).toLocaleString('ja-JP') : priceText}
                    </b>
                    <span
                        className={`block text-[13px] font-bold ${toneOf(isHeld ? Math.round(s.profitJpy) : change)}`}
                    >
                        {isHeld ? signedYen(s.profitJpy) : hasPrice ? signedPercent(change) : ''}
                    </span>
                </span>
                <span
                    className={`text-sub transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-90' : ''}`}
                >
                    <Icon name="chevronRight" size={18} />
                </span>
            </button>

            {isOpen && (
                <div className="space-y-4 pt-1 pb-5">
                    <dl className="grid grid-cols-3 gap-x-2 gap-y-3">
                        <Fact
                            label="いまの株価"
                            note={
                                <>
                                    {us && hasPrice && <span className="block">約{formatJpy(s.currentPriceJpy)}</span>}
                                    {isHeld && changeNote}
                                </>
                            }
                        >
                            {priceText}
                        </Fact>
                        {isHeld ? (
                            <>
                                <Fact
                                    label="平均の買値"
                                    note={
                                        <>
                                            {us && <span className="block">約{formatJpy(s.avgPriceJpy)}</span>}
                                            {hasPrice && `いまは ${signedPercent(s.dropFromAvg)}`}
                                        </>
                                    }
                                >
                                    {formatNativePrice(s.avgPrice, us)}
                                </Fact>
                                <Fact label="配当利回り" note={`年 ${formatJpy(s.annualDividendJpy)}`}>
                                    {formatPct(s.dividendYield)}
                                </Fact>
                            </>
                        ) : (
                            <>
                                <Fact label="打診で買うと" note={s.probeZone.yieldAtHigh !== null && '利回り'}>
                                    {formatPct(s.probeZone.yieldAtHigh)}
                                </Fact>
                                <Fact label="本命で買うと" note={s.coreZone.yieldAtHigh !== null && '利回り'}>
                                    {formatPct(s.coreZone.yieldAtHigh)}
                                </Fact>
                            </>
                        )}
                    </dl>

                    {isHeld && <HeldAdvice stock={s} onSell={onSell} onPromote1F={onPromote1F} />}

                    {(!isHeld || s.isTarget) && <ZoneBar {...s} />}

                    <div className="flex flex-wrap items-center gap-2">
                        {isHeld && (
                            <>
                                <button type="button" onClick={() => onBuy(s)} className={PILL_MAIN}>
                                    買い増す
                                </button>
                                <button type="button" onClick={() => onSell(s.id)} className={PILL_SUB}>
                                    売る
                                </button>
                            </>
                        )}
                        {s.sheetTarget === 'watch' && (
                            <button type="button" onClick={() => onBuy(s)} className={PILL_MAIN}>
                                買った
                            </button>
                        )}
                        {s.sheetTarget === 'recommended' && (
                            <button type="button" onClick={() => run(() => onMoveToWatch(s.id))} className={PILL_MAIN}>
                                検討に移す
                            </button>
                        )}
                        <button type="button" onClick={() => setIsEditing(true)} className={PILL_SUB}>
                            編集
                        </button>
                        {!isHeld && deleteButton(s.sheetTarget === 'watch' ? '検討から外す' : '候補から外す')}
                    </div>

                    {isHeld && (
                        <Switch
                            label="買い増しの対象にする"
                            checked={s.isTarget}
                            onChange={(next) => run(() => onToggleTarget(s.id, next))}
                        />
                    )}

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                        <Fact label="銘柄コード">
                            {s.symbol}
                            {us && '（米国株）'}
                        </Fact>
                        {isHeld && (
                            <Fact label="持っている数">
                                {s.shares}
                                {s.sharesUnit}
                            </Fact>
                        )}
                        <Fact label="役割">{floorNames || '未設定'}</Fact>
                        <Fact label="業種">{s.sector || '未設定'}</Fact>
                        <Fact label="1株の年間配当">
                            {s.dividend > 0 ? formatNativePrice(s.dividend, us) : '未設定'}
                        </Fact>
                        {!isHeld && <Fact label="いまの利回り">{s.dividend > 0 ? formatPct(s.dividendYield) : '—'}</Fact>}
                        <Fact label="撤退の目安">
                            {s.exitPrice !== null ? formatNativePrice(s.exitPrice, us) : '未設定'}
                        </Fact>
                        {isHeld && (
                            <Fact label="購入日" note={s.purchaseDate && s.holdingLabel}>
                                {s.purchaseDate || '未設定'}
                            </Fact>
                        )}
                        <Fact label="口座">{s.account || '未設定'}</Fact>
                    </dl>

                    {yieldNotes(s).length > 0 && (
                        <p className="text-[13px] text-sub">配当利回り：{yieldNotes(s).join('、')}</p>
                    )}

                    {s.memo && (
                        <p className="text-sm break-words whitespace-pre-wrap">
                            <span className="text-sub">メモ　</span>
                            <MemoText text={s.memo} />
                        </p>
                    )}
                </div>
            )}

            {isEditing && (
                <StockEditDialog
                    stock={s}
                    onSave={onSaveEdit}
                    onDelete={isHeld && <div className="text-center">{deleteButton('この銘柄を削除')}</div>}
                    onClose={() => setIsEditing(false)}
                />
            )}
        </article>
    );
};
