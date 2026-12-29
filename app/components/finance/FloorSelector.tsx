import React from 'react';
import { StrategyFloor } from '@/app/types';
import { STRATEGY_FLOOR_ORDER, STRATEGY_FLOORS, parseStrategyFloors } from '@/lib/financeUtils';

export const FLOOR_FILLS: Record<StrategyFloor, string> = {
    '1F': 'bg-invest-fill',
    '2F': 'bg-invest-trust',
    '3F': 'bg-invest-stock',
};

/** 3階建ての役割を選ぶ（複数選べる） */
export const FloorSelector: React.FC<{
    value: StrategyFloor[];
    onChange: (next: StrategyFloor[]) => void;
}> = ({ value, onChange }) => {
    const selected = parseStrategyFloors(value);

    const toggle = (floor: StrategyFloor) =>
        onChange(STRATEGY_FLOOR_ORDER.filter((f) => (f === floor ? !selected.includes(f) : selected.includes(f))));

    return (
        <fieldset>
            <legend className="mb-1 text-[13px] text-sub">3階建ての役割（いくつでも）</legend>
            <div className="grid grid-cols-3 gap-2">
                {STRATEGY_FLOOR_ORDER.map((f) => {
                    const isOn = selected.includes(f);
                    return (
                        <button
                            key={f}
                            type="button"
                            aria-pressed={isOn}
                            onClick={() => toggle(f)}
                            className={`min-h-14 rounded-xl border-2 px-1 text-[13px] leading-snug ${
                                isOn ? `border-foreground font-bold ${FLOOR_FILLS[f]}` : 'border-transparent bg-field'
                            }`}
                        >
                            <span className="block">{STRATEGY_FLOORS[f].floorNum}</span>
                            <span className="block">{STRATEGY_FLOORS[f].shortName}</span>
                        </button>
                    );
                })}
            </div>
        </fieldset>
    );
};
