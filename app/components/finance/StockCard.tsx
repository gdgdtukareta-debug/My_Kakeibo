import React, { useEffect, useRef, useState } from 'react';
import { EnrichedStock, StrategyFloor } from '@/app/types';
import {
    SECTOR_OPTIONS,
    formatJpy,
    formatNativePrice,
    formatPct,
    normalizePurchaseDate,
    parseOptionalNumber,
    parseStrategyFloors,
} from '@/lib/financeUtils';
import { FloorBadges, FloorSelector, FloorStripe } from './FloorSelector';
import { FloorYieldGuide, LineRow, LineStatusBadge, ZoneBar } from './ZoneBar';

type StockCardProps = {
    stock: EnrichedStock;
    onSaveEdit: (
        stockId: string,
        sheetTarget: 'held' | 'watch' | 'recommended',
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
    ) => Promise<void>;
    onQuickSaveFloors: (
        stockId: string,
        sheetTarget: 'held' | 'watch' | 'recommended',
        floors: StrategyFloor[]
    ) => Promise<void>;
    onSaveMemo: (
        stockId: string,
        sheetTarget: 'held' | 'watch' | 'recommended',
        memo: string
    ) => Promise<void>;
    onToggleTarget?: (stockId: string, nextVal: boolean) => Promise<void>;
    onDelete: (stockId: string, sheetTarget: 'held' | 'watch' | 'recommended') => Promise<void>;
    onOpenBuyModal: (sheetTarget: 'held' | 'watch', stockId: string) => void;
    onOpenSellModal: (stockId: string, presetShares?: number) => void;
    onPromote1F?: (stockId: string) => Promise<void>;
    onMoveRecommendedToWatch?: (stockId: string) => Promise<void>;
};

function renderMemoWithLinks(text: string): React.ReactNode {
    const parts = text.split(/(https:\/\/[^\s　]+)/g);
    return parts.map((part, idx) => {
        if (/^https:\/\/[^\s　]+$/.test(part)) {
            return (
                <a
                    key={idx}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-sky-300 underline hover:text-sky-200 break-all"
                >
                    {part}
                </a>
            );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
}

export const StockCard: React.FC<StockCardProps> = ({
    stock: s,
    onSaveEdit,
    onQuickSaveFloors,
    onSaveMemo,
    onToggleTarget,
    onDelete,
    onOpenBuyModal,
    onOpenSellModal,
    onPromote1F,
    onMoveRecommendedToWatch,
}) => {
    const [showDetail, setShowDetail] = useState(false);
    const [showQuickFloor, setShowQuickFloor] = useState(false);
    const [quickFloors, setQuickFloors] = useState<StrategyFloor[]>(s.strategyFloors);
    const [showEdit, setShowEdit] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [pendingLabel, setPendingLabel] = useState<string | null>(null);
    const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 編集フォーム状態
    const [editName, setEditName] = useState(s.name);
    const [editSector, setEditSector] = useState(s.sector);
    const [editPDate, setEditPDate] = useState(s.purchaseDate);
    const [editExit, setEditExit] = useState(s.exitPrice !== null ? String(s.exitPrice) : '');
    const [editFloors, setEditFloors] = useState<StrategyFloor[]>(s.strategyFloors);
    const [editPl, setEditPl] = useState(s.probeLow !== null ? String(s.probeLow) : '');
    const [editPh, setEditPh] = useState(s.probeHigh !== null ? String(s.probeHigh) : '');
    const [editCl, setEditCl] = useState(s.coreLow !== null ? String(s.coreLow) : '');
    const [editCh, setEditCh] = useState(s.coreHigh !== null ? String(s.coreHigh) : '');
    const [editDiv, setEditDiv] = useState(s.dividend ? String(s.dividend) : '');
    const [editMemo, setEditMemo] = useState(s.memo);
    const [editErr, setEditErr] = useState('');

    useEffect(() => {
        return () => {
            if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        };
    }, []);

    const openEditForm = () => {
        setEditName(s.name);
        setEditSector(s.sector);
        setEditPDate(s.purchaseDate);
        setEditExit(s.exitPrice !== null ? String(s.exitPrice) : '');
        setEditFloors(parseStrategyFloors(s.strategyFloors));
        setEditPl(s.probeLow !== null ? String(s.probeLow) : '');
        setEditPh(s.probeHigh !== null ? String(s.probeHigh) : '');
        setEditCl(s.coreLow !== null ? String(s.coreLow) : '');
        setEditCh(s.coreHigh !== null ? String(s.coreHigh) : '');
        setEditDiv(s.dividend ? String(s.dividend) : '');
        setEditMemo(s.memo);
        setEditErr('');
        setShowEdit((prev) => !prev);
    };

    const handleDeleteClick = async () => {
        if (!confirmDelete) {
            setConfirmDelete(true);
            if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
            deleteTimerRef.current = setTimeout(() => setConfirmDelete(false), 4000);
            return;
        }
        if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        setConfirmDelete(false);
        setPendingLabel(s.sheetTarget === 'watch' ? '検討から外しています…' : '削除中…');
        try {
            await onDelete(s.id, s.sheetTarget);
        } finally {
            setPendingLabel(null);
        }
    };

    const handleSaveQuickFloors = async () => {
        setPendingLabel('階層を保存中…');
        try {
            await onQuickSaveFloors(s.id, s.sheetTarget, quickFloors);
            setShowQuickFloor(false);
        } finally {
            setPendingLabel(null);
        }
    };

    const handleSaveEdit = async () => {
        const checkNum = (raw: string, label: string, allowZero: boolean): { ok: true; val: number | null } | { ok: false; err: string } => {
            const n = parseOptionalNumber(raw);
            if (raw.trim() !== '' && n === null) {
                return { ok: false, err: `「${label}」は数字で入力してください` };
            }
            if (n !== null && n < 0) {
                return { ok: false, err: `「${label}」には0以上の数字を入力してください` };
            }
            if (!allowZero && n === 0) return { ok: true, val: null };
            return { ok: true, val: n };
        };

        const rPl = checkNum(editPl, '打診買いラインの下限', false);
        if (!rPl.ok) return setEditErr(rPl.err);
        const rPh = checkNum(editPh, '打診買いラインの上限', false);
        if (!rPh.ok) return setEditErr(rPh.err);
        const rCl = checkNum(editCl, '本命ラインの下限', false);
        if (!rCl.ok) return setEditErr(rCl.err);
        const rCh = checkNum(editCh, '本命ラインの上限', false);
        if (!rCh.ok) return setEditErr(rCh.err);
        const rDiv = checkNum(editDiv, '1株あたりの年間配当', true);
        if (!rDiv.ok) return setEditErr(rDiv.err);
        const rExit = checkNum(editExit, '撤退金額', false);
        if (!rExit.ok) return setEditErr(rExit.err);

        let normalizedPDate: string | undefined;
        if (s.sheetTarget === 'held') {
            if (editPDate.trim()) {
                const pd = normalizePurchaseDate(editPDate);
                if (!pd) return setEditErr('「購入日」を正しい日付で入力してください');
                normalizedPDate = pd;
            } else {
                normalizedPDate = '';
            }
        }

        setEditErr('');
        setPendingLabel('保存中…');
        try {
            await onSaveEdit(s.id, s.sheetTarget, {
                name: editName.trim() || s.name,
                sector: editSector.trim(),
                purchaseDate: normalizedPDate,
                exitPrice: rExit.val,
                dividend: rDiv.val ?? 0,
                memo: editMemo.trim(),
                probeLow: rPl.val,
                probeHigh: rPh.val,
                coreLow: rCl.val,
                coreHigh: rCh.val,
                strategyFloors: editFloors,
            });
            setShowEdit(false);
        } finally {
            setPendingLabel(null);
        }
    };

    const handleMemoPrompt = async () => {
        const nextMemo = prompt('銘柄メモを入力してください（買いたい理由や目標価格など）:', s.memo || '');
        if (nextMemo === null) return;
        setPendingLabel('メモ保存中…');
        try {
            await onSaveMemo(s.id, s.sheetTarget, nextMemo.trim());
        } finally {
            setPendingLabel(null);
        }
    };

    const isHeld = s.sheetTarget === 'held';
    const isWatch = s.sheetTarget === 'watch';
    const isRecommended = s.sheetTarget === 'recommended';
    const us = s.isUS;
    const floors = s.strategyFloors;
    const unitLabel = us ? 'USD・ドル' : '円';

    // 編集フォームの利回りプレビュー計算
    const previewDiv = parseOptionalNumber(editDiv) ?? 0;
    const pLow = parseOptionalNumber(editPl);
    const pHigh = parseOptionalNumber(editPh);
    const cLow = parseOptionalNumber(editCl);
    const cHigh = parseOptionalNumber(editCh);
    const pEff = pHigh && pHigh > 0 ? pHigh : pLow;
    const cEff = cHigh && cHigh > 0 ? cHigh : cLow;
    const calcY = (price: number | null | undefined) =>
        previewDiv > 0 && price && price > 0 ? `${((previewDiv / price) * 100).toFixed(2)}%` : '—';

    // ボーダーカラー判定
    let borderCls = 'border-slate-800';
    if (isHeld) {
        if (s.isBelowExitPrice) borderCls = 'card-exit-alert';
        else if (floors.includes('2F') && (s.isPlus20FromAvg || s.isOver3Years)) borderCls = 'border-cyan-500/60';
        else if (s.isTarget && s.lineStatus === 'core_in') borderCls = 'border-rose-500/60';
        else if (s.isTarget && s.lineStatus === 'probe_in') borderCls = 'border-teal-500/60';
    } else {
        if (s.lineStatus === 'core_in') borderCls = 'glow-core';
        else if (s.lineStatus === 'probe_in') borderCls = 'glow-probe';
        else if (s.lineStatus === 'core_near' || s.lineStatus === 'probe_near') borderCls = 'glow-near';
    }

    const priceOk = !s.isPriceError && s.currentPrice > 0;
    const chg = Number(s.priceChangePercent) || 0;
    const chgAbs = Number(s.priceChange) || 0;
    const chgColor = chg > 0 ? 'text-emerald-400' : chg < 0 ? 'text-rose-400' : 'text-slate-400';
    const chgShort = `${chg > 0 ? '▲+' : chg < 0 ? '▼' : ''}${chg.toFixed(1)}%`;
    const chgFull = priceOk
        ? `${chg > 0 ? '▲' : chg < 0 ? '▼' : ''} ${chgAbs > 0 ? '+' : chgAbs < 0 ? '−' : ''}${
              us
                  ? '$' + Math.abs(chgAbs).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                  : Math.abs(chgAbs).toLocaleString('ja-JP', { maximumFractionDigits: 2 })
          } (${chg > 0 ? '+' : ''}${chg.toFixed(2)}%)`
        : '—';

    const profitSign = s.profitJpy >= 0 ? '+' : '';
    const profitColor = s.profitJpy > 0 ? 'text-emerald-400' : s.profitJpy < 0 ? 'text-rose-400' : 'text-slate-300';
    const dropAvgSign = s.dropFromAvg >= 0 ? '+' : '';
    const dropAvgColor = s.dropFromAvg > 0 ? 'text-emerald-400' : s.dropFromAvg < 0 ? 'text-rose-400' : 'text-slate-300';
    const usdVal = us ? s.currentPrice * s.shares : 0;
    const usdProfit = us ? (s.currentPrice - s.avgPrice) * s.shares : 0;

    return (
        <article
            className={`floor-card card-glass rounded-2xl p-4 pl-5 flex flex-col gap-2.5 ${borderCls} transition shadow-md relative ${
                pendingLabel ? 'opacity-60 pointer-events-none' : ''
            }`}
        >
            {pendingLabel && (
                <div className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/95 border border-indigo-500/70 text-indigo-100 text-[11px] font-bold shadow">
                    <span className="inline-block w-3 h-3 border-2 border-white/30 border-t-indigo-400 rounded-full animate-spin" />
                    <span>{pendingLabel}</span>
                </div>
            )}

            <FloorStripe floors={floors} />

            {/* 3階建て戦略バッジバー */}
            <FloorBadges
                floors={floors}
                onQuickEdit={() => {
                    setQuickFloors(parseStrategyFloors(s.strategyFloors));
                    setShowQuickFloor((prev) => !prev);
                }}
            />

            {showQuickFloor && (
                <div className="p-3 rounded-xl border border-amber-500/35 bg-slate-950/90 flex flex-col gap-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-200">
                            🏢 3階建て戦略の役割を選択{' '}
                            <span className="text-[11px] font-normal text-slate-400">（複数選択OK）</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowQuickFloor(false)}
                            className="text-slate-400 hover:text-white text-sm leading-none"
                        >
                            ✕
                        </button>
                    </div>
                    <FloorSelector value={quickFloors} onChange={setQuickFloors} />
                    <div className="flex items-center gap-2 pt-0.5">
                        <button
                            type="button"
                            onClick={handleSaveQuickFloors}
                            className="text-xs px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition shadow"
                        >
                            役割を保存
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowQuickFloor(false)}
                            className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-semibold transition"
                        >
                            閉じる
                        </button>
                    </div>
                </div>
            )}

            {/* 銘柄タイトル・メタバッジ */}
            <div className="flex justify-between items-start gap-2">
                <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-base text-white break-words">
                            {s.name} ({s.symbol})
                        </span>
                        {us && (
                            <span className="bg-sky-500/20 text-sky-200 border border-sky-500/40 text-[11px] px-1.5 py-px rounded font-bold">
                                🇺🇸 米国株
                            </span>
                        )}
                        {s.sector ? (
                            <span className="text-[11px] bg-slate-800 text-slate-200 border border-slate-700 px-1.5 py-px rounded">
                                🏭 {s.sector}
                            </span>
                        ) : (
                            isHeld && (
                                <span className="text-[11px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-1.5 py-px rounded">
                                    業種未設定
                                </span>
                            )
                        )}
                        {s.exitPrice !== null && (
                            <span
                                className={`text-[11px] px-1.5 py-px rounded tabular-nums ${
                                    s.isBelowExitPrice
                                        ? 'bg-rose-600 text-white font-bold'
                                        : 'bg-slate-800/80 text-slate-300 border border-slate-700'
                                }`}
                            >
                                🚨 撤退目安: {formatNativePrice(s.exitPrice, us)}
                            </span>
                        )}
                        {isWatch && <span className="hb-watch">🌱 購入検討中</span>}
                        {isRecommended && (
                            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold bg-amber-500/15 text-amber-200 border border-amber-500/40">
                                ✨ Geminiおすすめ候補
                            </span>
                        )}
                        {s.isPriceError && (
                            <span className="bg-amber-500/20 text-amber-300 text-[11px] px-1.5 py-px rounded">
                                株価未取得
                            </span>
                        )}
                    </div>

                    {isHeld && (
                        <>
                            <div className="text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 flex-wrap">
                                <span className="tabular-nums">
                                    保有: <strong>{s.shares}{s.sharesUnit}</strong> | 平均買値:{' '}
                                    {formatNativePrice(s.avgPrice, us)}
                                    {us && (
                                        <span className="text-slate-400 text-[11px]">
                                            {' '}
                                            (約{formatJpy(s.avgPriceJpy)})
                                        </span>
                                    )}
                                </span>
                                <span className="hidden sm:inline text-slate-600">|</span>
                                <span className="text-emerald-400 font-bold tabular-nums">
                                    💰 年間配当:{' '}
                                    {us
                                        ? `約${formatJpy(s.annualDividendJpy)} / $${s.annualDividend.toFixed(2)} (1株 ${formatNativePrice(s.dividend, us)})`
                                        : `${formatJpy(s.annualDividendJpy)} (1株 ${formatNativePrice(s.dividend, us)})`}
                                </span>
                            </div>
                            {s.purchaseDate && (
                                <div className="text-[11px] text-slate-400 tabular-nums">
                                    📅 購入日: {s.purchaseDate}
                                    {s.holdingLabel ? `（${s.holdingLabel}）` : ''}
                                </div>
                            )}
                        </>
                    )}
                </div>

                {isHeld ? (
                    s.isBelowExitPrice && (
                        <span className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black shadow flex-shrink-0">
                            🚨 撤退目安
                        </span>
                    )
                ) : (
                    <div className="flex-shrink-0">
                        <LineStatusBadge
                            lineStatus={s.lineStatus}
                            probeZone={s.probeZone}
                            coreZone={s.coreZone}
                            nearestLineDistancePct={s.nearestLineDistancePct}
                        />
                    </div>
                )}
            </div>

            <FloorYieldGuide floors={floors} dividendYield={s.dividendYield} dividend={s.dividend} />

            {/* 価格・評価額エリア */}
            {isHeld ? (
                <div className="grid grid-cols-2 gap-2 bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-xs">
                    <div>
                        <div className="text-slate-400">
                            現在株価 <span className="text-slate-500">(利回り {s.dividendYield}%)</span>
                        </div>
                        <div className="flex items-baseline gap-1.5 flex-wrap mt-0.5">
                            <span className="text-base font-extrabold text-white tabular-nums">
                                {formatNativePrice(s.currentPrice, us)}
                            </span>
                            {us && (
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                    (約{formatJpy(s.currentPriceJpy)})
                                </span>
                            )}
                            <span className={`text-[11px] font-bold ${chgColor} tabular-nums`}>{chgShort}</span>
                        </div>
                        <div className="text-slate-300 mt-1 tabular-nums">
                            評価額: <strong className="text-white">{formatJpy(s.valuationJpy)}</strong>
                            {us && (
                                <span className="text-[11px] text-slate-400 font-normal">
                                    {' '}
                                    (${usdVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="border-l border-slate-800/80 pl-3">
                        <div className="text-slate-400">評価損益</div>
                        <div className={`text-sm sm:text-base font-extrabold ${profitColor} mt-0.5 tabular-nums`}>
                            {profitSign}
                            {formatJpy(s.profitJpy)}
                            {us && (
                                <span className="text-[11px] font-semibold opacity-85">
                                    {' '}
                                    ({usdProfit >= 0 ? '+' : '-'}$
                                    {Math.abs(usdProfit).toLocaleString('en-US', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                    })}
                                    )
                                </span>
                            )}
                        </div>
                        <div className="text-slate-300 mt-1 tabular-nums">
                            買値比:{' '}
                            <strong className={dropAvgColor}>
                                {dropAvgSign}
                                {s.dropFromAvg}%
                            </strong>
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                        <p className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums tracking-tight">
                            {priceOk ? formatNativePrice(s.currentPrice, us) : '—'}
                        </p>
                        {us && priceOk && (
                            <span className="text-xs text-slate-400 font-semibold tabular-nums">
                                (約{formatJpy(s.currentPriceJpy)})
                            </span>
                        )}
                        <p className={`text-sm font-bold tabular-nums ${chgColor}`}>
                            <span className="text-[11px] font-normal text-slate-500 mr-1">前日比</span>
                            {chgFull}
                        </p>
                    </div>
                    <dl className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2">
                            <dt className="text-[10px] text-slate-400 leading-tight">年間配当／株</dt>
                            <dd className="text-base font-extrabold text-white tabular-nums mt-0.5">
                                {s.dividend > 0 ? formatNativePrice(s.dividend, us) : '—'}
                            </dd>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                                {s.dividend > 0 && priceOk
                                    ? `今の利回り ${formatPct(s.dividendYield)}`
                                    : '配当が未入力'}
                            </div>
                        </div>
                        {[
                            { title: '打診買い上限なら', zone: s.probeZone, color: 'text-teal-300' },
                            { title: '本命上限なら', zone: s.coreZone, color: 'text-rose-300' },
                        ].map((cell) => (
                            <div
                                key={cell.title}
                                className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2"
                            >
                                <dt className="text-[10px] text-slate-400 leading-tight">{cell.title}</dt>
                                <dd
                                    className={`text-base font-extrabold ${
                                        cell.zone.yieldAtHigh !== null ? cell.color : 'text-slate-600'
                                    } tabular-nums mt-0.5`}
                                >
                                    {formatPct(cell.zone.yieldAtHigh)}
                                </dd>
                                <div className="text-[10px] text-slate-500 tabular-nums">
                                    {cell.zone.effHigh !== null
                                        ? cell.zone.yieldAtHigh !== null
                                            ? `${formatNativePrice(cell.zone.effHigh, us)}で買うと`
                                            : '配当が未入力'
                                        : 'ライン未設定'}
                                </div>
                            </div>
                        ))}
                    </dl>
                </>
            )}

            {/* 保有株の戦略サポートヒント */}
            {isHeld && (
                <>
                    {s.isBelowExitPrice && (
                        <div className="rounded-xl border border-rose-500/80 bg-rose-950/50 p-3 flex items-center justify-between gap-2 flex-wrap text-xs shadow-sm">
                            <div className="min-w-0 flex-1">
                                <div className="font-extrabold text-rose-200">
                                    🚨 撤退金額に到達（撤退・見直しを検討）
                                </div>
                                <p className="text-[11px] text-rose-100/90 mt-0.5 leading-relaxed tabular-nums">
                                    現在株価 <strong>{formatNativePrice(s.currentPrice, us)}</strong>{' '}
                                    が、撤退金額 <strong>{formatNativePrice(s.exitPrice, us)}</strong>{' '}
                                    以下になっています。業績や保有理由を見直しましょう。
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => onOpenSellModal(s.id, s.shares)}
                                className="text-[11px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition shadow flex-shrink-0"
                            >
                                売却画面を開く
                            </button>
                        </div>
                    )}

                    {floors.includes('2F') && s.isPlus20FromAvg && (
                        <div className="rounded-xl border border-cyan-400/70 bg-gradient-to-br from-cyan-950/60 via-slate-900/90 to-amber-950/40 p-3 flex flex-col gap-2.5 text-xs shadow-sm">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-extrabold text-cyan-200">🔔 2階 +20%到達！出口サポート</span>
                                <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                                    買値比 +{s.dropFromAvg}%
                                </span>
                            </div>

                            <div className="rounded-lg bg-slate-950/75 border border-amber-500/35 p-2.5 flex flex-col gap-2">
                                <div className="font-bold text-amber-200">
                                    ① 「1階（永久保有）」へ昇格できるか確認チェック
                                </div>
                                <div className="grid grid-cols-1 gap-1 text-[11px] text-slate-300">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" className="rounded bg-slate-900 border-slate-600" />
                                        <span>他社に負けない強み（競争力）がある</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" className="rounded bg-slate-900 border-slate-600" />
                                        <span>お金の面で安心できる（借金が多すぎない）</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" className="rounded bg-slate-900 border-slate-600" />
                                        <span>配当を大事にしてくれる姿勢がある</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input type="checkbox" className="rounded bg-slate-900 border-slate-600" />
                                        <span>これから事業が先細りする心配がない</span>
                                    </label>
                                </div>
                                {onPromote1F && (
                                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                                        <span className="text-[10px] text-slate-400">
                                            すべて当てはまるなら1階へ格上げできます
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => onPromote1F(s.id)}
                                            className="text-[11px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold transition shadow"
                                        >
                                            🏛️ 1階へ昇格する
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="rounded-lg bg-slate-950/75 border border-cyan-500/35 p-2.5 flex flex-col gap-2">
                                <div className="font-bold text-cyan-200">② 昇格しない場合：「半分だけ売る？」提案</div>
                                <p className="text-[11px] text-slate-300 leading-relaxed">
                                    {s.shares >= 2 ? (
                                        <>
                                            まずは半分（<strong>{Math.floor(s.shares / 2)}株</strong>
                                            ）だけ利益を確定して<strong>投資待機資金（1階・3階の買い増し資金）</strong>
                                            へ戻し、残り半分は保有を続けるのが基本です。
                                        </>
                                    ) : (
                                        <>現在 {s.shares}株のため半分に分けられません。全額売って投資待機資金へ戻すか、保有継続をご検討ください。</>
                                    )}
                                </p>
                                <div className="flex items-center gap-2 flex-wrap">
                                    {s.shares >= 2 && (
                                        <button
                                            type="button"
                                            onClick={() => onOpenSellModal(s.id, Math.floor(s.shares / 2))}
                                            className="text-[11px] px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold transition shadow"
                                        >
                                            ✂️ 半分だけ売る（{Math.floor(s.shares / 2)}株）
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => onOpenSellModal(s.id, s.shares)}
                                        className="text-[11px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-500/40 font-bold transition"
                                    >
                                        💰 全額売る（天井圏向け）
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {floors.includes('2F') &&
                        !s.isPlus20FromAvg &&
                        !s.isPriceError &&
                        s.avgPrice > 0 &&
                        s.currentPrice > 0 &&
                        s.dropFromAvg >= 15 && (
                            <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/25 px-3 py-2 text-[11px] text-cyan-200 flex items-center justify-between gap-2 flex-wrap">
                                <span>
                                    📈 <strong>2階 出口目安（+20%）まであと {Math.max(0.1, 20 - s.rawDropFromAvg).toFixed(1)}%</strong>
                                </span>
                                <span className="text-cyan-300 font-bold tabular-nums">
                                    現在 買値比 +{s.dropFromAvg}%
                                </span>
                            </div>
                        )}

                    {floors.includes('2F') && s.isOver3Years && (
                        <div className="rounded-xl border border-amber-400/60 bg-amber-950/35 px-3 py-2.5 text-[11px] text-amber-100 leading-relaxed flex flex-col gap-0.5">
                            <div className="font-extrabold text-amber-300">
                                ⏳ 購入から3年以上経過（3年見直しルール）
                            </div>
                            <div>
                                購入日 {s.purchaseDate} から <strong>{s.holdingLabel}</strong>{' '}
                                たっています。これからも成長や配当を期待して持ち続けるか、別の銘柄へ入れ替えるか見直すタイミングです。
                            </div>
                        </div>
                    )}

                    {floors.includes('1F') && !floors.includes('2F') && s.isPlus20FromAvg && (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                            🏛️ <strong>1階・永久保有中</strong>（+{s.dropFromAvg}%上昇中も原則売らずに長期保有・大きく下がった時に少しずつ買い増し）
                        </div>
                    )}

                    {floors.includes('3F') &&
                        (s.shares < 100 ? (
                            <div className="rounded-xl border border-fuchsia-500/35 bg-fuchsia-950/20 px-3 py-2 text-[11px] flex flex-col gap-1.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap text-fuchsia-200">
                                    <span className="font-bold">
                                        🎁 3階・優待100株まであと {Math.max(0, 100 - s.shares)}株
                                    </span>
                                    <span className="text-fuchsia-300/90 tabular-nums">
                                        {s.shares} / 100株（到達までは配当のみ）
                                    </span>
                                </div>
                                <div className="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden border border-fuchsia-500/20">
                                    <div
                                        className="bg-gradient-to-r from-fuchsia-500 to-pink-400 h-full rounded-full"
                                        style={{ width: `${Math.min(100, (s.shares / 100) * 100).toFixed(1)}%` }}
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="rounded-xl border border-fuchsia-500/40 bg-fuchsia-950/25 px-3 py-2 text-[11px] text-fuchsia-200 font-semibold">
                                🎉 3階・株主優待ライン（100株）達成済み・長期保有枠
                            </div>
                        ))}
                </>
            )}

            {/* 2段階ライン＆1年値動きゲージ */}
            {(isWatch || isRecommended || s.isTarget) && (
                <div
                    className={`rounded-xl border ${
                        s.lineStatus === 'core_in'
                            ? 'border-rose-500/60'
                            : s.lineStatus === 'probe_in'
                            ? 'border-teal-500/60'
                            : s.lineStatus === 'core_near' || s.lineStatus === 'probe_near'
                            ? 'border-amber-500/50'
                            : 'border-slate-800'
                    } bg-slate-950/55 p-3 flex flex-col gap-1.5 text-xs`}
                >
                    {isHeld && (
                        <div className="flex justify-between items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-200">🎯 買い増し目標ライン</span>
                            <LineStatusBadge
                                lineStatus={s.lineStatus}
                                probeZone={s.probeZone}
                                coreZone={s.coreZone}
                                nearestLineDistancePct={s.nearestLineDistancePct}
                            />
                        </div>
                    )}
                    <div className="divide-y divide-slate-800/80">
                        <LineRow kind="probe" zone={s.probeZone} showYield={isHeld} isUS={us} />
                        <LineRow kind="core" zone={s.coreZone} showYield={isHeld} isUS={us} />
                    </div>
                    <ZoneBar
                        isUS={us}
                        isPriceError={s.isPriceError}
                        currentPrice={s.currentPrice}
                        week52Low={s.week52Low}
                        week52High={s.week52High}
                        probeZone={s.probeZone}
                        coreZone={s.coreZone}
                    />
                </div>
            )}

            {/* 折りたたみ詳細 */}
            {showDetail && (
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[11px] pt-2 border-t border-slate-800/80">
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2">
                        <dt className="text-slate-400">直近1年最高値</dt>
                        <dd className="font-bold text-white tabular-nums mt-0.5">
                            {s.week52High > 0 ? formatNativePrice(s.week52High, us) : '—'}
                        </dd>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2">
                        <dt className="text-slate-400">直近1年最安値</dt>
                        <dd className="font-bold text-white tabular-nums mt-0.5">
                            {s.week52Low > 0 ? formatNativePrice(s.week52Low, us) : '—'}
                        </dd>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2">
                        <dt className="text-slate-400">撤退金額</dt>
                        <dd
                            className={`font-bold ${
                                s.isBelowExitPrice ? 'text-rose-300' : 'text-white'
                            } tabular-nums mt-0.5`}
                        >
                            {s.exitPrice !== null ? formatNativePrice(s.exitPrice, us) : '未設定'}
                        </dd>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-1.5 py-2">
                        <dt className="text-slate-400">{isHeld ? '購入日' : '口座区分'}</dt>
                        <dd className="font-bold text-white tabular-nums mt-0.5">
                            {isHeld ? s.purchaseDate || '未設定' : s.account || '購入検討中'}
                        </dd>
                    </div>
                </dl>
            )}

            {/* メモ */}
            {(isHeld || s.memo) && (
                <div
                    onClick={handleMemoPrompt}
                    className="text-xs text-slate-300 flex items-start gap-1.5 cursor-pointer hover:text-white pt-1 border-t border-slate-800/70"
                >
                    <span className="text-slate-400 whitespace-nowrap">📝 メモ:</span>
                    <span className="leading-relaxed break-words">
                        {s.memo ? (
                            renderMemoWithLinks(s.memo)
                        ) : (
                            <span className="text-slate-500 italic">タップして入力</span>
                        )}
                    </span>
                </div>
            )}

            {/* アクションボタン行 */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <button
                    type="button"
                    onClick={() => setShowDetail((prev) => !prev)}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-700 font-semibold transition"
                >
                    {showDetail ? '▲ 詳細を閉じる' : '▼ 詳細を見る'}
                </button>
                <button
                    type="button"
                    onClick={openEditForm}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600/40 font-semibold transition"
                >
                    ✏️ 編集・ライン
                </button>

                {isHeld && (
                    <>
                        <button
                            type="button"
                            onClick={() => onOpenBuyModal('held', s.id)}
                            className="text-xs px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-300 hover:bg-emerald-600 hover:text-white font-semibold transition"
                        >
                            💼 買い増し
                        </button>
                        <span className="flex-1" />
                        {onToggleTarget && (
                            <button
                                type="button"
                                onClick={() => onToggleTarget(s.id, !s.isTarget)}
                                className={`text-xs px-2.5 py-1.5 rounded-lg border transition font-semibold flex-shrink-0 ${
                                    s.isTarget
                                        ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40 hover:bg-indigo-600/30'
                                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                                }`}
                            >
                                {s.isTarget ? '🎯 買い増し対象: ON' : '⚪ 買い増し対象: OFF'}
                            </button>
                        )}
                    </>
                )}

                {isWatch && (
                    <>
                        <button
                            type="button"
                            onClick={handleDeleteClick}
                            className={
                                confirmDelete
                                    ? 'text-xs px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition shadow-md animate-pulse'
                                    : 'text-xs px-2.5 py-1.5 rounded-lg border border-rose-500/35 bg-rose-950/20 text-rose-300 hover:bg-rose-500/20 font-semibold transition'
                            }
                        >
                            {confirmDelete ? '本当に外す？' : '🗑️ 検討から外す'}
                        </button>
                        <span className="flex-1" />
                        <button
                            type="button"
                            onClick={() => onOpenBuyModal('watch', s.id)}
                            className="text-xs px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600 hover:text-white font-semibold transition"
                        >
                            💼 購入した（保有へ移動）
                        </button>
                    </>
                )}

                {isRecommended && (
                    <>
                        <button
                            type="button"
                            onClick={handleDeleteClick}
                            className={
                                confirmDelete
                                    ? 'text-xs px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition shadow-md animate-pulse'
                                    : 'text-xs px-2.5 py-1.5 rounded-lg border border-rose-500/35 bg-rose-950/20 text-rose-300 hover:bg-rose-500/20 font-semibold transition'
                            }
                        >
                            {confirmDelete ? '本当に外す？' : '🗑️ 候補から外す'}
                        </button>
                        <span className="flex-1" />
                        {onMoveRecommendedToWatch && (
                            <button
                                type="button"
                                onClick={() => onMoveRecommendedToWatch(s.id)}
                                className="text-xs px-3 py-1.5 rounded-lg border border-teal-500/40 bg-teal-600/20 text-teal-200 hover:bg-teal-600 hover:text-white font-semibold transition"
                            >
                                🎯 購入検討へ移す
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* インライン編集フォーム */}
            {showEdit && (
                <div className="mt-1 p-3.5 rounded-xl border border-indigo-500/40 bg-slate-950/90 flex flex-col gap-3 text-xs">
                    <div className="flex items-center justify-between">
                        <span className="font-bold text-indigo-200 text-sm">
                            ✏️ 銘柄情報・ライン・撤退金額の編集{us ? '（🇺🇸 USD建て）' : ''}
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowEdit(false)}
                            className="text-slate-400 hover:text-white text-base leading-none"
                        >
                            ✕
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                            <label className="block text-slate-400 mb-1">銘柄名（表示名）</label>
                            <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="block text-slate-400 mb-1">業種（選択または自由入力）</label>
                            <input
                                type="text"
                                list="finance-sector-options"
                                value={editSector}
                                onChange={(e) => setEditSector(e.target.value)}
                                placeholder={`例: ${us ? '米国高配当ETF' : '銀行業'}`}
                                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {isHeld && (
                            <div>
                                <label className="block text-slate-400 mb-1">購入日（保有開始日）</label>
                                <input
                                    type="date"
                                    value={editPDate}
                                    onChange={(e) => setEditPDate(e.target.value)}
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500"
                                />
                            </div>
                        )}
                        <div>
                            <label className="block text-slate-400 mb-1">
                                撤退金額（{unitLabel}・下回ったら見直し）
                            </label>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={editExit}
                                onChange={(e) => setEditExit(e.target.value)}
                                placeholder={us ? '例: 95.00' : '例: 2,700'}
                                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500 tabular-nums"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-slate-300 font-semibold mb-1.5">
                            🏢 3階建て戦略の役割（複数選択OK）
                        </label>
                        <FloorSelector value={editFloors} onChange={setEditFloors} />
                    </div>

                    <div className="rounded-xl border border-teal-500/40 bg-teal-950/20 p-2.5 flex flex-col gap-1.5">
                        <div className="font-bold text-teal-300 flex items-center gap-1.5 flex-wrap">
                            <span className="dot-probe" />
                            打診買いライン
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">下限（{unitLabel}）</label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={editPl}
                                    onChange={(e) => setEditPl(e.target.value)}
                                    placeholder="空欄でもOK"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500 tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">上限（{unitLabel}）</label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={editPh}
                                    onChange={(e) => setEditPh(e.target.value)}
                                    placeholder="空欄でもOK"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-teal-500 tabular-nums"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-2.5 flex flex-col gap-1.5">
                        <div className="font-bold text-rose-300 flex items-center gap-1.5 flex-wrap">
                            <span className="dot-core" />
                            本命ライン
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-slate-400 mb-1">下限（{unitLabel}）</label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={editCl}
                                    onChange={(e) => setEditCl(e.target.value)}
                                    placeholder="空欄でもOK"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-rose-500 tabular-nums"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-400 mb-1">上限（{unitLabel}）</label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={editCh}
                                    onChange={(e) => setEditCh(e.target.value)}
                                    placeholder="空欄でもOK"
                                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-rose-500 tabular-nums"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                            <label className="block text-slate-400 mb-1">
                                1株あたりの年間配当（{unitLabel}）
                            </label>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={editDiv}
                                onChange={(e) => setEditDiv(e.target.value)}
                                placeholder={us ? '例: 3.48' : '例: 64'}
                                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500 tabular-nums"
                            />
                        </div>
                        <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-2.5 text-[11px] leading-relaxed flex flex-col justify-center">
                            {previewDiv > 0 ? (
                                <>
                                    <div className="text-slate-300">
                                        今の株価で買うと <strong className="text-white">{calcY(s.currentPrice)}</strong>
                                    </div>
                                    <div className="text-teal-300">
                                        打診買い上限で買うと <strong>{calcY(pEff)}</strong>
                                    </div>
                                    <div className="text-rose-300">
                                        本命上限で買うと <strong>{calcY(cEff)}</strong>
                                    </div>
                                </>
                            ) : (
                                <span className="text-slate-500">
                                    💡 年間配当を入れると、各ラインで買ったときの利回りが表示されます
                                </span>
                            )}
                        </div>
                    </div>

                    <div>
                        <label className="block text-slate-400 mb-1">メモ（買いたい理由・条件など）</label>
                        <textarea
                            rows={2}
                            value={editMemo}
                            onChange={(e) => setEditMemo(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white text-sm outline-none focus:border-indigo-500"
                        />
                    </div>

                    {editErr && <p className="text-rose-300 font-semibold">⚠️ {editErr}</p>}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                            type="button"
                            onClick={handleSaveEdit}
                            className="text-xs px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition shadow-md"
                        >
                            保存する
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowEdit(false)}
                            className="text-xs px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-semibold transition"
                        >
                            キャンセル
                        </button>
                        {!isRecommended && (
                            <button
                                type="button"
                                onClick={() => {
                                    setShowEdit(false);
                                    onOpenBuyModal(isWatch ? 'watch' : 'held', s.id);
                                }}
                                className="text-xs px-3 py-2 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 font-semibold transition"
                            >
                                {isWatch ? '💼 購入した（保有へ移動）' : '💼 買い増しを登録'}
                            </button>
                        )}
                        <span className="flex-1" />
                        <button
                            type="button"
                            onClick={handleDeleteClick}
                            className={
                                confirmDelete
                                    ? 'text-xs px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition shadow-md animate-pulse'
                                    : 'text-xs px-3 py-2 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 font-semibold transition'
                            }
                        >
                            {confirmDelete
                                ? isWatch
                                    ? '本当に外す？'
                                    : '本当に削除する'
                                : isWatch
                                ? '🗑️ 検討から外す'
                                : '削除'}
                        </button>
                    </div>
                </div>
            )}

            <datalist id="finance-sector-options">
                {SECTOR_OPTIONS.map((sec) => (
                    <option key={sec} value={sec} />
                ))}
            </datalist>
        </article>
    );
};
