import React from 'react';
import { StrategyFloor } from '@/app/types';
import { STRATEGY_FLOOR_ORDER, STRATEGY_FLOORS, parseStrategyFloors } from '@/lib/financeUtils';

const BADGE_CLS: Record<StrategyFloor, string> = {
    '1F': 'fb-1f',
    '2F': 'fb-2f',
    '3F': 'fb-3f',
};

const SELECTED_CHIP_CLS: Record<StrategyFloor, string> = {
    '1F': 'bg-amber-500/20 border-amber-400/85 shadow-[0_0_12px_rgba(245,158,11,0.2)]',
    '2F': 'bg-cyan-500/20 border-cyan-400/85 shadow-[0_0_12px_rgba(6,182,212,0.2)]',
    '3F': 'bg-fuchsia-500/20 border-fuchsia-400/85 shadow-[0_0_12px_rgba(217,70,239,0.2)]',
};

export const FloorStripe: React.FC<{ floors: StrategyFloor[] }> = ({ floors }) => {
    const list = parseStrategyFloors(floors);
    if (list.length === 0) return null;

    let background = '';
    if (list.length === 1) {
        const m = STRATEGY_FLOORS[list[0]];
        background = `linear-gradient(180deg, ${m.colorTop} 0%, ${m.colorBottom} 100%)`;
    } else if (list.length === 2) {
        const m0 = STRATEGY_FLOORS[list[0]];
        const m1 = STRATEGY_FLOORS[list[1]];
        background = `linear-gradient(180deg, ${m0.colorTop} 0%, ${m0.colorBottom} 49%, ${m1.colorTop} 51%, ${m1.colorBottom} 100%)`;
    } else {
        const m0 = STRATEGY_FLOORS[list[0]];
        const m1 = STRATEGY_FLOORS[list[1]];
        const m2 = STRATEGY_FLOORS[list[2]];
        background = `linear-gradient(180deg, ${m0.colorTop} 0%, ${m0.colorBottom} 32%, ${m1.colorTop} 34%, ${m1.colorBottom} 66%, ${m2.colorTop} 68%, ${m2.colorBottom} 100%)`;
    }

    return <div className="floor-stripe" style={{ background }} aria-hidden="true" />;
};

export const FloorBadges: React.FC<{
    floors: StrategyFloor[];
    onQuickEdit?: () => void;
}> = ({ floors, onQuickEdit }) => {
    const list = parseStrategyFloors(floors);

    if (list.length === 0) {
        if (!onQuickEdit) {
            return <span className="fb-unset">🏢 階層未設定</span>;
        }
        return (
            <div>
                <button
                    type="button"
                    onClick={onQuickEdit}
                    className="fb-unset hover:border-slate-400 hover:text-slate-200 transition cursor-pointer"
                >
                    🏢 階層未設定 ＋ 設定する
                </button>
            </div>
        );
    }

    const badges = (
        <div className="flex items-center gap-1.5 flex-wrap">
            {list.map((f) => {
                const m = STRATEGY_FLOORS[f];
                return (
                    <span key={f} className={`fb ${BADGE_CLS[f]}`}>
                        <span className="fb-tag">{m.floorNum}</span>
                        <span>
                            {m.icon} {m.shortName}
                        </span>
                    </span>
                );
            })}
        </div>
    );

    if (!onQuickEdit) return badges;

    return (
        <div className="flex items-center justify-between gap-2 flex-wrap">
            {badges}
            <button
                type="button"
                onClick={onQuickEdit}
                className="text-[11px] px-2 py-0.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 font-semibold transition flex-shrink-0"
            >
                🏢 階層変更
            </button>
        </div>
    );
};

export const FloorSelector: React.FC<{
    value: StrategyFloor[];
    onChange: (next: StrategyFloor[]) => void;
}> = ({ value, onChange }) => {
    const selected = new Set(parseStrategyFloors(value));

    const toggle = (floor: StrategyFloor) => {
        const next = new Set(selected);
        if (next.has(floor)) next.delete(floor);
        else next.add(floor);
        onChange(STRATEGY_FLOOR_ORDER.filter((f) => next.has(f)));
    };

    return (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            {STRATEGY_FLOOR_ORDER.map((f) => {
                const m = STRATEGY_FLOORS[f];
                const isOn = selected.has(f);
                return (
                    <button
                        key={f}
                        type="button"
                        onClick={() => toggle(f)}
                        className={`text-left flex flex-col gap-0.5 px-2.5 py-2 rounded-xl border transition select-none cursor-pointer ${
                            isOn
                                ? SELECTED_CHIP_CLS[f]
                                : 'border-slate-700/85 bg-slate-900/75 hover:border-slate-500'
                        }`}
                    >
                        <div className="flex items-center justify-between gap-1">
                            <span className="font-extrabold text-[11px] text-white">
                                {m.icon} {m.floorNum}・{m.shortName}
                            </span>
                            <span
                                className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-black border flex-shrink-0 ${
                                    isOn
                                        ? 'bg-white text-slate-900 border-white'
                                        : 'bg-slate-900/80 text-transparent border-slate-600'
                                }`}
                            >
                                ✓
                            </span>
                        </div>
                        <span className="text-[10px] text-slate-300/85 leading-tight">{m.subtitle}</span>
                    </button>
                );
            })}
        </div>
    );
};
