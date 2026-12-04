import React from 'react';
import { LineStatus, StrategyFloor, ZoneEvaluation } from '@/app/types';
import { formatNativePrice, formatPct, parseStrategyFloors } from '@/lib/financeUtils';

export const ZoneBadge: React.FC<{ zone: ZoneEvaluation; kind: 'probe' | 'core' }> = ({
    zone,
    kind,
}) => {
    const inCls = kind === 'core' ? 'lb lb-core' : 'lb lb-probe';
    const inIcon = kind === 'core' ? '🔥' : '✅';
    switch (zone.status) {
        case 'in':
            return <span className={inCls}>{inIcon} ライン内</span>;
        case 'below':
            return <span className={inCls}>{inIcon} ラインより安い</span>;
        case 'near':
            return <span className="lb lb-near">👀 あと{formatPct(zone.distancePct, 1)}</span>;
        case 'far':
            return <span className="lb lb-far">あと{formatPct(zone.distancePct, 1)}</span>;
        case 'unknown':
            return <span className="lb lb-none">価格未取得</span>;
        default:
            return <span className="lb lb-none">未設定</span>;
    }
};

export const LineStatusBadge: React.FC<{
    lineStatus: LineStatus;
    probeZone: ZoneEvaluation;
    coreZone: ZoneEvaluation;
    nearestLineDistancePct: number | null;
}> = ({ lineStatus, probeZone, coreZone, nearestLineDistancePct }) => {
    switch (lineStatus) {
        case 'core_in':
            return <span className="lb lb-core">🔥 本命ライン到達</span>;
        case 'probe_in':
            return <span className="lb lb-probe">✅ 打診買いライン到達</span>;
        case 'core_near':
            return <span className="lb lb-near">👀 本命まであと{formatPct(coreZone.distancePct, 1)}</span>;
        case 'probe_near':
            return <span className="lb lb-near">👀 打診買いまであと{formatPct(probeZone.distancePct, 1)}</span>;
        case 'far':
            return <span className="lb lb-far">⏳ あと{formatPct(nearestLineDistancePct, 1)}</span>;
        case 'unknown':
            return <span className="lb lb-none">価格未取得</span>;
        default:
            return <span className="lb lb-none">ライン未設定</span>;
    }
};

export const LineRow: React.FC<{
    kind: 'probe' | 'core';
    zone: ZoneEvaluation;
    showYield: boolean;
    isUS: boolean;
}> = ({ kind, zone, showYield, isUS }) => {
    const meta =
        kind === 'core'
            ? { label: '本命ライン', dot: 'dot-core', color: 'text-rose-200', yColor: 'text-rose-300' }
            : { label: '打診買いライン', dot: 'dot-probe', color: 'text-teal-200', yColor: 'text-teal-300' };
    const hasRange = zone.low !== null || zone.high !== null;

    return (
        <div className="flex items-center justify-between gap-2 py-1.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span className={meta.dot} />
                <span className={`${meta.color} font-semibold whitespace-nowrap`}>{meta.label}</span>
                {hasRange ? (
                    <span className="text-white font-bold tabular-nums">
                        {zone.low !== null ? formatNativePrice(zone.low, isUS) : '—'} 〜{' '}
                        {zone.high !== null ? formatNativePrice(zone.high, isUS) : '—'}
                    </span>
                ) : (
                    <span className="text-slate-500 font-normal">未設定</span>
                )}
                {showYield && hasRange && zone.yieldAtHigh !== null && (
                    <span className={`text-[10px] ${meta.yColor} font-semibold`}>
                        （利回り {formatPct(zone.yieldAtHigh)}）
                    </span>
                )}
            </div>
            <ZoneBadge zone={zone} kind={kind} />
        </div>
    );
};

export const ZoneBar: React.FC<{
    isUS: boolean;
    isPriceError: boolean;
    currentPrice: number;
    week52Low: number;
    week52High: number;
    probeZone: ZoneEvaluation;
    coreZone: ZoneEvaluation;
}> = ({ isUS, isPriceError, currentPrice, week52Low, week52High, probeZone, coreZone }) => {
    const price = !isPriceError && currentPrice > 0 ? currentPrice : null;
    const lo1y = !isPriceError && week52Low > 0 ? week52Low : null;
    const hi1y = !isPriceError && week52High > 0 ? week52High : null;

    const pts = [
        price,
        lo1y,
        hi1y,
        probeZone.effLow,
        probeZone.effHigh,
        coreZone.effLow,
        coreZone.effHigh,
    ].filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);

    if (pts.length < 2) {
        return (
            <div className="text-[11px] text-slate-500 text-center py-2">
                株価がそろうと、直近1年の値動きとライン位置がここに表示されます
            </div>
        );
    }

    let min = Math.min(...pts);
    let max = Math.max(...pts);
    if (max - min <= 0) {
        min = min * 0.95;
        max = max * 1.05;
    }
    const pad = (max - min) * 0.06;
    min -= pad;
    max += pad;
    const pos = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));

    const renderBand = (z: ZoneEvaluation, kind: 'probe' | 'core', label: string) => {
        if (z.effLow === null || z.effHigh === null) return null;
        const a = Math.min(z.effLow, z.effHigh);
        const b = Math.max(z.effLow, z.effHigh);
        const single = z.low === null || z.high === null || a === b;
        let left = pos(a);
        let width = pos(b) - left;
        if (single || width < 2) {
            left = Math.max(0, left - 1);
            width = 2;
        }
        const title = `${label}: ${z.low !== null ? formatNativePrice(z.low, isUS) : '—'} 〜 ${
            z.high !== null ? formatNativePrice(z.high, isUS) : '—'
        }`;
        return (
            <div
                className={`zbar-band ${kind}${single ? ' marker' : ''}`}
                style={{ left: `${left.toFixed(2)}%`, width: `${width.toFixed(2)}%` }}
                title={title}
            />
        );
    };

    const leftLabel =
        lo1y !== null ? `1年最安値 ${formatNativePrice(lo1y, isUS)}` : formatNativePrice(Math.min(...pts), isUS);
    const rightLabel =
        hi1y !== null ? `1年最高値 ${formatNativePrice(hi1y, isUS)}` : formatNativePrice(Math.max(...pts), isUS);

    const pp = price !== null ? pos(price) : null;
    const labelLeft = pp !== null ? Math.max(10, Math.min(90, pp)) : null;

    return (
        <div className="zbar" aria-label="直近1年の値動きの中での、ラインと現在価格の位置">
            {price !== null && labelLeft !== null && (
                <div className="zbar-pin-label tabular-nums" style={{ left: `${labelLeft.toFixed(2)}%` }}>
                    今 {formatNativePrice(price, isUS)}
                </div>
            )}
            <div className="zbar-track">
                {lo1y !== null && hi1y !== null && hi1y > lo1y && (
                    <div
                        className="zbar-range"
                        style={{
                            left: `${pos(lo1y).toFixed(2)}%`,
                            width: `${(pos(hi1y) - pos(lo1y)).toFixed(2)}%`,
                        }}
                    />
                )}
                {renderBand(probeZone, 'probe', '打診買いライン')}
                {renderBand(coreZone, 'core', '本命ライン')}
                {pp !== null && <div className="zbar-pin" style={{ left: `${pp.toFixed(2)}%` }} />}
            </div>
            <div className="flex justify-between items-center mt-2 text-[10px] text-slate-400 tabular-nums gap-1">
                <span className="whitespace-nowrap">{leftLabel}</span>
                <span className="flex items-center gap-2 whitespace-nowrap">
                    <span className="flex items-center gap-1">
                        <span className="dot-probe dot-sm" />
                        打診買い
                    </span>
                    <span className="flex items-center gap-1">
                        <span className="dot-core dot-sm" />
                        本命
                    </span>
                </span>
                <span className="whitespace-nowrap">{rightLabel}</span>
            </div>
        </div>
    );
};

export const FloorYieldGuide: React.FC<{
    floors: StrategyFloor[];
    dividendYield: number;
    dividend: number;
}> = ({ floors, dividendYield, dividend }) => {
    const list = parseStrategyFloors(floors);
    if (!(dividend > 0) || !(dividendYield > 0) || list.length === 0) return null;
    const y = dividendYield.toFixed(2);

    return (
        <div className="flex flex-wrap gap-1.5">
            {list.includes('1F') &&
                (dividendYield >= 3.5 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 font-bold">
                        🏛️ 1階目安 {y}%（3.5%以上の即戦力）
                    </span>
                ) : dividendYield >= 3.0 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 font-bold">
                        🏛️ 1階目安 {y}%（3.0%以上クリア）
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                        🏛️ 1階目安 {y}%（目安3.0%未満）
                    </span>
                ))}
            {list.includes('2F') &&
                (dividendYield >= 4.5 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/45 font-bold">
                        🚀 2階目安 {y}%（⚠️ 4.5%以上・減配リスク注意）
                    </span>
                ) : dividendYield >= 3.8 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 font-bold">
                        🚀 2階目安 {y}%（3.8〜4.0%以上クリア）
                    </span>
                ) : dividendYield >= 3.3 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-semibold">
                        🚀 2階目安 {y}%（特例3.3〜3.7%圏）
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                        🚀 2階目安 {y}%（目安3.8%未満）
                    </span>
                ))}
            {list.includes('3F') && (
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-500/40 font-semibold">
                    🎁 3階: 配当{y}%＋普段使える優待で総合3.5%以上
                </span>
            )}
        </div>
    );
};
