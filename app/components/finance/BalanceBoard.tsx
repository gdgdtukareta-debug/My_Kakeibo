import React from 'react';
import { EnrichedStock, StrategyFloor } from '@/app/types';
import {
    STRATEGY_FLOOR_ORDER,
    STRATEGY_FLOOR_TARGETS,
    STRATEGY_FLOORS,
    parseStrategyFloors,
    roundNum,
} from '@/lib/financeUtils';

export type FloorFilterValue = 'all' | StrategyFloor | 'unset';

type BalanceBoardProps = {
    stocks: EnrichedStock[];
    currentFloorFilter: FloorFilterValue;
    onSelectFloor: (floor: FloorFilterValue) => void;
};

export const BalanceBoard: React.FC<BalanceBoardProps> = ({
    stocks,
    currentFloorFilter,
    onSelectFloor,
}) => {
    let c1 = 0;
    let c2 = 0;
    let c3 = 0;
    let cUnset = 0;
    let hit2F = 0;
    let review2F = 0;
    let done3F = 0;
    let grow3F = 0;

    const floorVal: Record<StrategyFloor, number> = { '1F': 0, '2F': 0, '3F': 0 };
    let categorizedVal = 0;
    let uncategorizedVal = 0;
    let hasMultiFloor = false;

    const sectorMap: Record<string, { name: string; valuation: number; count: number }> = {};
    let totalVal = 0;
    let unsetSectorCount = 0;

    stocks.forEach((s) => {
        const fl = parseStrategyFloors(s.strategyFloors);
        const val = Number(s.valuationJpy) || 0;
        totalVal += val;

        if (fl.length === 0) {
            cUnset++;
            uncategorizedVal += val;
        } else {
            categorizedVal += val;
            if (fl.length > 1) hasMultiFloor = true;
            const share = val / fl.length;
            fl.forEach((f) => {
                floorVal[f] += share;
            });
        }

        if (fl.includes('1F')) c1++;
        if (fl.includes('2F')) {
            c2++;
            if (s.isPlus20FromAvg) hit2F++;
            if (s.isOver3Years) review2F++;
        }
        if (fl.includes('3F')) {
            c3++;
            if (s.shares >= 100) done3F++;
            else grow3F++;
        }

        const sec = String(s.sector || '').trim();
        if (!sec) {
            unsetSectorCount++;
        } else {
            if (!sectorMap[sec]) sectorMap[sec] = { name: sec, valuation: 0, count: 0 };
            sectorMap[sec].valuation += val;
            sectorMap[sec].count += 1;
        }
    });

    const floorPcts: Record<StrategyFloor, number> = {
        '1F': categorizedVal > 0 ? roundNum((floorVal['1F'] / categorizedVal) * 100, 1) : 0,
        '2F': categorizedVal > 0 ? roundNum((floorVal['2F'] / categorizedVal) * 100, 1) : 0,
        '3F': categorizedVal > 0 ? roundNum((floorVal['3F'] / categorizedVal) * 100, 1) : 0,
    };

    const floorCounts: Record<StrategyFloor, number> = { '1F': c1, '2F': c2, '3F': c3 };

    const barColors: Record<StrategyFloor, string> = {
        '1F': 'bg-amber-400',
        '2F': 'bg-cyan-400',
        '3F': 'bg-fuchsia-400',
    };
    const textColors: Record<StrategyFloor, string> = {
        '1F': 'text-amber-200',
        '2F': 'text-cyan-200',
        '3F': 'text-fuchsia-200',
    };

    const imbalanceMsgs: string[] = [];
    if (categorizedVal > 0) {
        STRATEGY_FLOOR_ORDER.forEach((f) => {
            const m = STRATEGY_FLOORS[f];
            const diff = roundNum(floorPcts[f] - STRATEGY_FLOOR_TARGETS[f], 1);
            if (Math.abs(diff) >= 10) {
                imbalanceMsgs.push(
                    diff > 0
                        ? `${m.floorNum}が目標${STRATEGY_FLOOR_TARGETS[f]}%より多めです（+${diff}%）`
                        : `${m.floorNum}が目標${STRATEGY_FLOOR_TARGETS[f]}%より少なめです（${diff}%）`
                );
            }
        });
    }

    const totalStocks = stocks.length;
    const sectors = Object.values(sectorMap)
        .map((item) => ({
            ...item,
            pct: totalVal > 0 ? roundNum((item.valuation / totalVal) * 100, 1) : 0,
        }))
        .sort((a, b) => b.valuation - a.valuation);

    const over30 = sectors.filter((x) => x.pct > 30);
    const warn25 = sectors.filter((x) => x.pct >= 25 && x.pct <= 30);

    const boardRing: Record<StrategyFloor, string> = {
        '1F': 'ring-2 ring-amber-400 bg-amber-950/45 border-transparent',
        '2F': 'ring-2 ring-cyan-400 bg-cyan-950/45 border-transparent',
        '3F': 'ring-2 ring-fuchsia-400 bg-fuchsia-950/45 border-transparent',
    };
    const boardDefault: Record<StrategyFloor, string> = {
        '1F': 'bg-amber-950/25 border-amber-500/35 hover:border-amber-400',
        '2F': 'bg-cyan-950/25 border-cyan-500/35 hover:border-cyan-400',
        '3F': 'bg-fuchsia-950/25 border-fuchsia-500/35 hover:border-fuchsia-400',
    };

    return (
        <div className="card-glass rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3 border-slate-700/80 shadow-md">
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                    <span className="text-base">🏢</span>
                    <h2 className="text-xs sm:text-sm font-bold text-white">
                        3階建て戦略 ＆ 全体バランス確認
                    </h2>
                    <span className="text-[11px] text-slate-400 hidden sm:inline">
                        （タップで各階に絞り込み）
                    </span>
                </div>
                {cUnset > 0 && (
                    <button
                        type="button"
                        onClick={() => onSelectFloor('unset')}
                        className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/40 hover:bg-amber-500/25 font-semibold transition"
                    >
                        未設定 {cUnset}銘柄
                    </button>
                )}
            </div>

            <div className="grid grid-cols-3 gap-2">
                {STRATEGY_FLOOR_ORDER.map((f) => {
                    const m = STRATEGY_FLOORS[f];
                    const active = currentFloorFilter === f;
                    const countColor =
                        f === '1F' ? 'text-amber-200' : f === '2F' ? 'text-cyan-200' : 'text-fuchsia-200';
                    const titleColor =
                        f === '1F' ? 'text-amber-300' : f === '2F' ? 'text-cyan-300' : 'text-fuchsia-300';

                    return (
                        <button
                            key={f}
                            type="button"
                            onClick={() => onSelectFloor(f)}
                            className={`text-left rounded-xl p-2.5 border transition flex flex-col gap-0.5 ${
                                active ? boardRing[f] : boardDefault[f]
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1">
                                <span className={`text-[11px] font-extrabold ${titleColor}`}>
                                    {m.icon} {m.floorNum}・{m.shortName}
                                </span>
                            </div>
                            <div className="flex items-baseline gap-1 mt-0.5">
                                <span className={`text-lg sm:text-xl font-extrabold ${countColor} tabular-nums`}>
                                    {floorCounts[f]}
                                </span>
                                <span className="text-[10px] text-slate-400">銘柄</span>
                                <span className={`text-xs font-extrabold ${titleColor} tabular-nums ml-auto`}>
                                    {floorPcts[f]}%
                                </span>
                            </div>
                            {f === '1F' && (
                                <div className="text-[10px] text-amber-100/80 leading-tight">
                                    目標 40%・配当3.0%+
                                </div>
                            )}
                            {f === '2F' &&
                                (hit2F > 0 || review2F > 0 ? (
                                    <div className="text-[10px] text-amber-300 font-bold leading-tight">
                                        🔔 {[hit2F > 0 ? `+20% ${hit2F}件` : '', review2F > 0 ? `3年 ${review2F}件` : '']
                                            .filter(Boolean)
                                            .join(' / ')}
                                    </div>
                                ) : (
                                    <div className="text-[10px] text-cyan-100/80 leading-tight">
                                        目標 30%・+20%出口
                                    </div>
                                ))}
                            {f === '3F' && (
                                <div className="text-[10px] text-fuchsia-100/80 leading-tight">
                                    {done3F + grow3F > 0
                                        ? `目標 30%・達成${done3F}/育成${grow3F}`
                                        : '目標 30%・総合3.5%+'}
                                </div>
                            )}
                        </button>
                    );
                })}
            </div>

            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-200">
                        ⚖️ 3つの階の金額バランス{' '}
                        <span className="font-normal text-slate-400">
                            （目標: 1階 40% / 2階 30% / 3階 30%）
                        </span>
                    </span>
                </div>
                <div className="flex flex-col gap-2">
                    {STRATEGY_FLOOR_ORDER.map((f) => {
                        const m = STRATEGY_FLOORS[f];
                        const actual = floorPcts[f];
                        const target = STRATEGY_FLOOR_TARGETS[f];
                        const diff = roundNum(actual - target, 1);
                        const diffSign = diff > 0 ? '+' : '';
                        const diffCls =
                            Math.abs(diff) >= 10
                                ? diff > 0
                                    ? 'text-amber-300 font-bold'
                                    : 'text-sky-300 font-bold'
                                : 'text-slate-400';

                        return (
                            <div key={f} className="flex flex-col gap-1">
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className={`font-bold ${textColors[f]}`}>
                                        {m.icon} {m.floorNum}（{m.shortName}）
                                    </span>
                                    <span className="tabular-nums text-slate-200">
                                        ¥{Math.round(floorVal[f]).toLocaleString()}
                                        <strong className={`ml-1 ${textColors[f]}`}>{actual}%</strong>
                                        <span className="text-slate-500"> / 目標{target}%</span>
                                        <span className={`ml-1 ${diffCls}`}>
                                            ({diffSign}
                                            {diff}%)
                                        </span>
                                    </span>
                                </div>
                                <div className="relative w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                                    <div
                                        className={`${barColors[f]} h-full rounded-full transition-all duration-300`}
                                        style={{ width: `${Math.min(100, actual)}%` }}
                                    />
                                    <div
                                        className="absolute top-0 bottom-0 w-0.5 bg-white/80"
                                        style={{ left: `${target}%` }}
                                        title={`目標 ${target}%`}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
                {(imbalanceMsgs.length > 0 || categorizedVal > 0 || cUnset > 0) && (
                    <div className="text-[11px] leading-relaxed flex flex-col gap-1.5">
                        {imbalanceMsgs.length > 0 ? (
                            <div className="rounded-lg bg-amber-950/35 border border-amber-500/40 px-2.5 py-1.5 text-amber-200">
                                ⚠️ バランス目安と少しズレがあります：{imbalanceMsgs.join(' ／ ')}
                            </div>
                        ) : categorizedVal > 0 ? (
                            <div className="rounded-lg bg-emerald-950/30 border border-emerald-500/35 px-2.5 py-1.5 text-emerald-200">
                                ✅ 3つの階のバランスはおおむね目標通りです！
                            </div>
                        ) : null}
                        {cUnset > 0 && uncategorizedVal >= 0 && (
                            <div className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-300">
                                💡 役割が未設定の銘柄が {cUnset}銘柄（¥
                                {Math.round(uncategorizedVal).toLocaleString()}）あります。カード右上の「🏢
                                階層変更」から設定できます。
                            </div>
                        )}
                    </div>
                )}
                {hasMultiFloor && (
                    <div className="text-[10px] text-slate-500">
                        ※ 複数の階を兼ねる銘柄は、評価額を各階に均等に分けて割合を計算しています。
                    </div>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-200">📦 持っている銘柄の数</span>
                        <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                totalStocks > 20
                                    ? 'bg-rose-600/30 text-rose-200 border border-rose-500/50'
                                    : totalStocks >= 15
                                    ? 'bg-amber-500/25 text-amber-200 border border-amber-500/45'
                                    : 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                            }`}
                        >
                            {totalStocks} / 15〜20銘柄
                        </span>
                    </div>
                    <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-300 ${
                                totalStocks > 20
                                    ? 'bg-rose-500'
                                    : totalStocks >= 15
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, (totalStocks / 20) * 100).toFixed(1)}%` }}
                        />
                    </div>
                    <div
                        className={`text-[11px] leading-relaxed ${
                            totalStocks > 20
                                ? 'text-rose-300 font-semibold'
                                : totalStocks >= 15
                                ? 'text-amber-200 font-semibold'
                                : 'text-slate-300'
                        }`}
                    >
                        {totalStocks === 0
                            ? '目安は合計15〜20銘柄までです。'
                            : totalStocks > 20
                            ? `🚨 上限目安（20銘柄）を ${totalStocks - 20}銘柄 超えています！管理しやすいよう銘柄の絞り込みを検討しましょう。`
                            : totalStocks >= 15
                            ? '⚠️ 目安（15〜20銘柄）の範囲に到達しています。新しい銘柄を増やす時は入れ替えも検討しましょう。'
                            : `✅ ちょうどよい銘柄数です（目安15〜20銘柄まであと ${15 - totalStocks}〜${20 - totalStocks}銘柄）。`}
                    </div>
                </div>

                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-200">🏭 同じ業種へのかたより</span>
                        <span className="text-[10px] text-slate-400">目安: 全体の25〜30%まで</span>
                    </div>
                    <div className="text-[11px] text-slate-400 leading-relaxed">
                        {over30.length > 0 ? (
                            <span className="text-rose-300 font-bold">
                                🚨 {over30.map((x) => `${x.name}(${x.pct}%)`).join('・')} が30%を超えています！同じ業種にかたよりすぎないようご注意ください。
                            </span>
                        ) : warn25.length > 0 ? (
                            <span className="text-amber-200 font-bold">
                                ⚠️ {warn25.map((x) => `${x.name}(${x.pct}%)`).join('・')} が上限目安（25〜30%）に近づいています。
                            </span>
                        ) : sectors.length > 0 ? (
                            <span className="text-emerald-300">✅ どの業種も25%未満に収まっています。</span>
                        ) : null}
                        {unsetSectorCount > 0 && (
                            <span className="block text-amber-200/90 mt-0.5">
                                💡 業種未設定が {unsetSectorCount}銘柄あります（「✏️ 編集」から登録可）。
                            </span>
                        )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        {sectors.length === 0 ? (
                            <div className="text-[11px] text-slate-500">
                                業種が登録されると割合グラフが表示されます。
                            </div>
                        ) : (
                            sectors.slice(0, 6).map((sec) => {
                                const barCls =
                                    sec.pct > 30
                                        ? 'bg-rose-500'
                                        : sec.pct >= 25
                                        ? 'bg-amber-400'
                                        : 'bg-indigo-400';
                                const pctCls =
                                    sec.pct > 30
                                        ? 'text-rose-300 font-bold'
                                        : sec.pct >= 25
                                        ? 'text-amber-300 font-bold'
                                        : 'text-slate-300';
                                return (
                                    <div key={sec.name} className="flex flex-col gap-0.5">
                                        <div className="flex justify-between items-center text-[11px] gap-2">
                                            <span className="text-slate-200 truncate">
                                                {sec.name} <span className="text-slate-500">({sec.count})</span>
                                            </span>
                                            <span className={`tabular-nums ${pctCls}`}>{sec.pct}%</span>
                                        </div>
                                        <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                            <div
                                                className={`${barCls} h-full rounded-full`}
                                                style={{ width: `${Math.min(100, sec.pct)}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>

            <details className="text-xs bg-slate-950/55 border border-slate-800 rounded-xl p-3">
                <summary className="font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer">
                    💡 「3階建て投資方針（v2.0）」ルールを確認{' '}
                    <span className="text-slate-500 font-normal">（タップで開く）</span>
                </summary>
                <div className="mt-2.5 flex flex-col gap-2.5 text-slate-300 leading-relaxed text-[11px]">
                    <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-700/80">
                        <div className="font-bold text-white">
                            ⚖️ 全体バランスの目安（日本株＋米国株は自動で円換算して合算）
                        </div>
                        <ul className="mt-1 space-y-0.5 text-slate-300/90 list-disc pl-4">
                            <li>
                                <strong>各階の金額割合</strong>：1階 <strong>40%</strong> ／ 2階{' '}
                                <strong>30%</strong> ／ 3階 <strong>30%</strong> を目安に整える
                            </li>
                            <li>
                                <strong>銘柄数の上限</strong>：合計 <strong>15〜20銘柄</strong> まで
                            </li>
                            <li>
                                <strong>同じ業種の上限</strong>：1つの業種は全体の{' '}
                                <strong>25〜30%以内</strong> に抑える
                            </li>
                        </ul>
                    </div>
                    <div className="p-2.5 rounded-lg bg-amber-950/25 border border-amber-500/30">
                        <div className="font-bold text-amber-300">
                            🏛️ 1階：永久保有株（土台・ずっと持ち続ける枠／目安40%）
                        </div>
                        <p className="text-slate-300/90 mt-0.5">
                            配当利回り <strong>3.0%以上</strong> が目安（<strong>3.5%以上なら即戦力</strong>）。値上がりしても原則売らず、大きく下がった時だけ少しずつ買い増します。
                        </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-cyan-950/25 border border-cyan-500/30">
                        <div className="font-bold text-cyan-300">
                            🚀 2階：配当＋成長の回収株（資金を増やす枠／目安30%）
                        </div>
                        <p className="text-slate-300/90 mt-0.5">
                            配当利回り <strong>3.8〜4.0%以上</strong> が目安（特例3.3〜3.7%、4.5%以上は減配注意）。+20%に届いたら「1階昇格」か「半分利確して投資待機資金へ戻す」を判断します。購入から3年で見直しを行います。
                        </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-fuchsia-950/25 border border-fuchsia-500/30">
                        <div className="font-bold text-fuchsia-300">
                            🎁 3階：株主優待＋配当の長期保有株（楽しみの枠／目安30%）
                        </div>
                        <p className="text-slate-300/90 mt-0.5">
                            配当と普段使える優待を合わせた<strong>総合利回り 3.5%以上</strong>が目安。100株まとめて買うか、単元未満株でコツコツ集めて長期保有します。
                        </p>
                    </div>
                </div>
            </details>
        </div>
    );
};
