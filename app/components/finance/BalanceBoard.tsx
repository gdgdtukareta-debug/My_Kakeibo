import React from 'react';
import { EnrichedStock, StrategyFloor } from '@/app/types';
import {
    STRATEGY_FLOOR_ORDER,
    STRATEGY_FLOOR_TARGETS,
    STRATEGY_FLOORS,
    parseStrategyFloors,
    roundNum,
} from '@/lib/financeUtils';
import { SUMMARY, TEXT_BUTTON } from '../ui';
import { FLOOR_FILLS } from './FloorSelector';

const MAX_STOCKS = 20;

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
        if (fl.includes('2F')) c2++;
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

    const totalStocks = stocks.length;
    const sectors = Object.values(sectorMap)
        .map((item) => ({
            ...item,
            pct: totalVal > 0 ? roundNum((item.valuation / totalVal) * 100, 1) : 0,
        }))
        .sort((a, b) => b.valuation - a.valuation);

    const crowded = sectors.filter((x) => x.pct > 30);
    const almostCrowded = sectors.filter((x) => x.pct >= 25 && x.pct <= 30);

    const targetNote = (floor: StrategyFloor) => {
        const target = STRATEGY_FLOOR_TARGETS[floor];
        if (categorizedVal <= 0) return `目標${target}%`;
        const diff = roundNum(floorPcts[floor] - target, 1);
        if (Math.abs(diff) < 2) return `目標${target}%のとおり`;
        return diff > 0 ? `目標${target}%、${diff}%多い` : `目標${target}%、あと${-diff}%`;
    };

    const countNote =
        totalStocks > MAX_STOCKS
            ? `目安の${MAX_STOCKS}銘柄を${totalStocks - MAX_STOCKS}銘柄超えています`
            : totalStocks >= 15
            ? `目安は15〜${MAX_STOCKS}銘柄。増やすときは入れ替えも考えましょう`
            : `目安は15〜${MAX_STOCKS}銘柄まで`;

    return (
        <section>
            <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">3階建てのバランス</h2>
                {cUnset > 0 && (
                    <button
                        type="button"
                        aria-pressed={currentFloorFilter === 'unset'}
                        onClick={() => onSelectFloor('unset')}
                        className={TEXT_BUTTON}
                    >
                        役割が未設定 {cUnset}
                    </button>
                )}
            </div>

            <div className="mt-1.5">
                {[...STRATEGY_FLOOR_ORDER].reverse().map((f, index) => (
                    <button
                        key={f}
                        type="button"
                        aria-pressed={currentFloorFilter === f}
                        onClick={() => onSelectFloor(f)}
                        // 押しやすさのため、割合が小さい階も48pxは確保する
                        style={{ minHeight: Math.max(48, floorPcts[f] * 1.9) }}
                        className="grid w-full grid-cols-[104px_minmax(0,1fr)] gap-2 text-left"
                    >
                        <span
                            className={`flex items-center justify-center border-2 border-foreground font-bold ${
                                index === 0 ? 'rounded-t-[10px]' : 'border-t-0'
                            } ${floorCounts[f] > 0 ? FLOOR_FILLS[f] : ''}`}
                        >
                            {STRATEGY_FLOORS[f].floorNum}
                        </span>
                        <span
                            className={`my-0.5 flex items-center justify-between gap-2 rounded-xl px-2.5 ${
                                currentFloorFilter === f ? 'bg-invest-soft' : ''
                            }`}
                        >
                            <span className="min-w-0 leading-snug">
                                <b>{STRATEGY_FLOORS[f].shortName}</b>
                                <span className="block text-[13px] text-sub">{targetNote(f)}</span>
                            </span>
                            <span className="text-right leading-snug">
                                <b className="text-xl">{Math.round(floorPcts[f])}%</b>
                                <span className="block text-[13px] text-sub">
                                    {Math.round(floorVal[f]).toLocaleString('ja-JP')}
                                </span>
                            </span>
                        </span>
                    </button>
                ))}
            </div>

            {(totalStocks > MAX_STOCKS || crowded.length > 0) && (
                <ul className="mt-3 text-sm text-alert">
                    {totalStocks > MAX_STOCKS && <li>{countNote}</li>}
                    {crowded.length > 0 && (
                        <li>
                            {crowded.map((x) => `${x.name}（${x.pct}%）`).join('、')}
                            にかたよっています。1つの業種は30%までが目安です
                        </li>
                    )}
                </ul>
            )}

            <details className="mt-1">
                <summary className={SUMMARY}>銘柄の数と業種の割合</summary>
                <div className="space-y-3 pb-3 text-sm">
                    <p>
                        <b>{totalStocks}銘柄</b>
                        <span className="block text-[13px] text-sub">{countNote}</span>
                    </p>
                    {done3F + grow3F > 0 && (
                        <p>
                            株主優待の100株に届いたのは {done3F}銘柄、まだなのは {grow3F}銘柄
                        </p>
                    )}
                    {almostCrowded.length > 0 && (
                        <p>
                            {almostCrowded.map((x) => `${x.name}（${x.pct}%）`).join('、')}は、目安の上限（30%）に近づいています
                        </p>
                    )}
                    {sectors.length > 0 && (
                        <ul className="space-y-2">
                            {sectors.slice(0, 6).map((sector) => (
                                <li key={sector.name}>
                                    <span className="flex justify-between gap-3">
                                        <span className="min-w-0 break-words">
                                            {sector.name} <span className="text-sub">{sector.count}銘柄</span>
                                        </span>
                                        <b className={sector.pct > 30 ? 'text-alert' : ''}>{sector.pct}%</b>
                                    </span>
                                    <span className="mt-1 block h-2 overflow-hidden rounded-full bg-field">
                                        <span
                                            className={`block h-full ${sector.pct > 30 ? 'bg-alert' : 'bg-invest-strong'}`}
                                            style={{ width: `${Math.min(100, sector.pct)}%` }}
                                        />
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {unsetSectorCount > 0 && (
                        <p className="text-[13px] text-sub">業種が未設定の銘柄が {unsetSectorCount} あります</p>
                    )}
                    {cUnset > 0 && (
                        <p className="text-[13px] text-sub">
                            役割が未設定の {cUnset}銘柄（{Math.round(uncategorizedVal).toLocaleString('ja-JP')}
                            円）は、3階建ての割合に入っていません。銘柄の「編集」で決められます
                        </p>
                    )}
                    {hasMultiFloor && (
                        <p className="text-[13px] text-sub">複数の階を兼ねる銘柄は、評価額を均等に分けて数えています</p>
                    )}
                </div>
            </details>

            <details>
                <summary className={SUMMARY}>3階建ての決まりを見る</summary>
                <dl className="space-y-3 pb-3 text-sm leading-relaxed">
                    <Rule name="1階 永久保有（目標40%）">
                        配当利回り3.0%以上が目安で、3.5%以上ならすぐ候補になります。値上がりしても原則売らず、大きく下がったときに少しずつ買い増します。
                    </Rule>
                    <Rule name="2階 成長回収（目標30%）">
                        配当利回り3.8〜4.0%以上が目安です（特例で3.3〜3.7%。4.5%以上は減配に注意）。+20%に届いたら、1階に上げるか、半分売って待機に戻します。買ってから3年たったら見直します。
                    </Rule>
                    <Rule name="3階 株主優待（目標30%）">
                        配当と、ふだん使える優待を合わせて3.5%以上が目安です。100株まとめて買うか、少しずつ100株まで増やします。
                    </Rule>
                    <Rule name="全体">
                        銘柄は合計15〜20まで、1つの業種は全体の25〜30%までにします。米国株は円に換算して合わせます。
                    </Rule>
                </dl>
            </details>
        </section>
    );
};

const Rule = ({ name, children }: { name: string; children: React.ReactNode }) => (
    <div>
        <dt className="font-bold">{name}</dt>
        <dd>{children}</dd>
    </div>
);
