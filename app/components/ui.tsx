import React, { useId, useState } from 'react';

export const INPUT = 'h-12 w-full min-w-0 rounded-xl bg-field px-3 text-base text-foreground placeholder:text-sub/70';
export const BUTTON_MAIN =
    'min-h-12 rounded-full bg-action px-5 text-[15px] font-bold text-action-on disabled:opacity-50';
export const BUTTON_SUB =
    'min-h-12 rounded-full border border-foreground px-5 text-[15px] font-bold disabled:opacity-50';
export const TEXT_BUTTON = 'min-h-11 text-[13px] underline underline-offset-4 disabled:opacity-50';
/** <details> の見出し */
export const SUMMARY = 'min-h-11 cursor-pointer py-3 text-[13px] underline underline-offset-4';

export const Field = ({
    label,
    note,
    className = '',
    children,
}: {
    label: React.ReactNode;
    note?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}) => (
    <label className={`block text-[13px] text-sub ${className}`}>
        {label}
        <span className="mt-1 block">{children}</span>
        {note && <span className="mt-1 block">{note}</span>}
    </label>
);

export function Segmented<T extends string>({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: ReadonlyArray<{ id: T; label: string }>;
    value: T;
    onChange: (next: T) => void;
}) {
    return (
        <div role="group" aria-label={label} className="flex rounded-full bg-field p-1">
            {options.map((option) => (
                <button
                    key={option.id}
                    type="button"
                    aria-pressed={option.id === value}
                    onClick={() => onChange(option.id)}
                    className={`h-11 min-w-0 flex-auto rounded-full px-1 text-sm whitespace-nowrap ${
                        option.id === value ? 'bg-action font-bold text-action-on' : 'text-sub'
                    }`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

export const Switch = ({
    label,
    note,
    checked,
    onChange,
}: {
    label: React.ReactNode;
    note?: React.ReactNode;
    checked: boolean;
    onChange: (next: boolean) => void;
}) => (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4">
        <span>
            <span className="block text-[15px]">{label}</span>
            {note && <span className="block text-[13px] text-sub">{note}</span>}
        </span>
        <input
            type="checkbox"
            role="switch"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-sub/50 transition-colors before:absolute before:top-1 before:left-1 before:h-5 before:w-5 before:rounded-full before:bg-background before:transition-transform checked:bg-action checked:before:translate-x-5"
        />
    </label>
);

/** 2つの行き先に分ける割合を決める */
export const SplitSlider = ({
    label,
    left,
    right,
    value,
    onChange,
}: {
    label: string;
    left: string;
    right: string;
    /** 左側の割合（0〜100） */
    value: number;
    onChange: (next: number) => void;
}) => (
    <div>
        <div className="flex justify-between text-sm">
            <span>
                {left} <b className="text-base">{value}%</b>
            </span>
            <span>
                {right} <b className="text-base">{100 - value}%</b>
            </span>
        </div>
        <input
            type="range"
            aria-label={label}
            aria-valuetext={`${left} ${value}%、${right} ${100 - value}%`}
            min={0}
            max={100}
            step={10}
            value={value}
            onChange={(e) => onChange(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
            className="h-11 w-full accent-action"
        />
    </div>
);

/** 記録できたことなどを、画面の下に短い時間だけ出す */
export const useToast = () => {
    const [message, setMessage] = useState('');
    const showToast = (next: string) => {
        setMessage(next);
        setTimeout(() => setMessage((prev) => (prev === next ? '' : prev)), 3800);
    };
    const toast = message && (
        <p
            role="status"
            className="fixed bottom-24 left-1/2 z-[60] w-max max-w-[92vw] -translate-x-1/2 rounded-[20px] bg-action px-5 py-3 text-center text-sm font-bold text-action-on"
        >
            {message}
        </p>
    );
    return { toast, showToast };
};

export const Dialog = ({
    title,
    onClose,
    children,
}: {
    title: string;
    onClose: () => void;
    children: React.ReactNode;
}) => {
    const titleId = useId();
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="max-h-full w-full max-w-md overflow-y-auto rounded-[20px] bg-background p-5 text-foreground"
            >
                <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 id={titleId} className="text-base font-bold">
                        {title}
                    </h3>
                    <button type="button" onClick={onClose} className="-mr-2 h-11 shrink-0 px-2 text-sm text-sub">
                        閉じる
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
};
