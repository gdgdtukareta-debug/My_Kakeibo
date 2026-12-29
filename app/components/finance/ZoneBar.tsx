import React from 'react';
import { ZoneEvaluation } from '@/app/types';
import { formatNativePrice } from '@/lib/financeUtils';

type Zone = Pick<ZoneEvaluation, 'low' | 'high' | 'effLow' | 'effHigh'>;

const formatRange = (zone: Zone, isUS: boolean) => {
    if (zone.low !== null && zone.high !== null) {
        return `${formatNativePrice(zone.low, isUS)}〜${formatNativePrice(zone.high, isUS)}`;
    }
    if (zone.high !== null) return `${formatNativePrice(zone.high, isUS)} 以下`;
    if (zone.low !== null) return formatNativePrice(zone.low, isUS);
    return '未設定';
};

const Legend = ({ color, name, text }: { color: string; name: string; text: string }) => (
    <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded ${color}`} />
        {name} {text}
    </span>
);

/** 直近1年の値動きの中で、買いたい値段の範囲といまの株価の位置を見せる */
export const ZoneBar: React.FC<{
    isUS: boolean;
    isPriceError: boolean;
    currentPrice: number;
    week52Low: number;
    week52High: number;
    probeZone: Zone;
    coreZone: Zone;
}> = ({ isUS, isPriceError, currentPrice, week52Low, week52High, probeZone, coreZone }) => {
    const usable = (value: number) => (!isPriceError && value > 0 ? value : null);
    const price = usable(currentPrice);
    const yearLow = usable(week52Low);
    const yearHigh = usable(week52High);

    const points = [
        price,
        yearLow,
        yearHigh,
        probeZone.effLow,
        probeZone.effHigh,
        coreZone.effLow,
        coreZone.effHigh,
    ].filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);

    const legend = (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            <Legend color="bg-invest-stock" name="本命" text={formatRange(coreZone, isUS)} />
            <Legend color="bg-invest-fill" name="打診" text={formatRange(probeZone, isUS)} />
        </div>
    );

    if (points.length < 2) {
        return (
            <div>
                <p className="text-[13px] text-sub">株価を取得できると、ここに1年の値動きが出ます</p>
                {legend}
            </div>
        );
    }

    let min = Math.min(...points);
    let max = Math.max(...points);
    if (max === min) {
        min *= 0.95;
        max *= 1.05;
    }
    const position = (v: number) => ((v - min) / (max - min)) * 100;

    const renderBand = (zone: Zone, color: string) => {
        if (zone.effLow === null || zone.effHigh === null) return null;
        const start = position(Math.min(zone.effLow, zone.effHigh));
        // 幅のない範囲も見えるように、少なくとも2%分は塗る
        const width = Math.max(2, position(Math.max(zone.effLow, zone.effHigh)) - start);
        return (
            <span
                className={`absolute inset-y-0 ${color}`}
                style={{ left: `${Math.min(start, 98)}%`, width: `${width}%` }}
            />
        );
    };

    return (
        <div>
            <div
                role="img"
                aria-label={`いまの株価 ${price === null ? '未取得' : formatNativePrice(price, isUS)}。本命 ${formatRange(
                    coreZone,
                    isUS
                )}、打診 ${formatRange(probeZone, isUS)}`}
                className="relative my-1.5 h-3.5"
            >
                <span className="absolute inset-0 overflow-hidden rounded-full">
                    <span
                        className="absolute inset-y-0 rounded-full bg-field"
                        style={{
                            left: `${yearLow === null ? 0 : position(yearLow)}%`,
                            right: `${yearHigh === null ? 0 : 100 - position(yearHigh)}%`,
                        }}
                    />
                    {renderBand(probeZone, 'bg-invest-fill')}
                    {renderBand(coreZone, 'bg-invest-stock')}
                </span>
                {price !== null && (
                    <span
                        className="absolute -inset-y-1.5 w-[3px] -translate-x-1/2 rounded-full bg-foreground"
                        style={{ left: `${Math.max(0.5, Math.min(99.5, position(price)))}%` }}
                    />
                )}
            </div>
            <div className="mt-2 flex justify-between text-[13px] text-sub">
                <span>
                    {yearLow !== null ? `1年の安値 ${formatNativePrice(yearLow, isUS)}` : formatNativePrice(min, isUS)}
                </span>
                <span>
                    {yearHigh !== null ? `高値 ${formatNativePrice(yearHigh, isUS)}` : formatNativePrice(max, isUS)}
                </span>
            </div>
            {legend}
        </div>
    );
};
