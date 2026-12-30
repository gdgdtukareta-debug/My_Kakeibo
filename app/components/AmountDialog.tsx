import React from 'react';

type AmountDialogProps = {
    title: string;
    description: React.ReactNode;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    submitLabel: string;
    onSubmit: () => void;
    onClose: () => void;
    isSubmitting?: boolean;
    max?: number;
};

/** 金額を1つだけ入れて実行する小さな確認画面 */
export const AmountDialog: React.FC<AmountDialogProps> = ({
    title,
    description,
    label,
    value,
    onChange,
    placeholder = '0',
    submitLabel,
    onSubmit,
    onClose,
    isSubmitting = false,
    max = 1000000000,
}) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="amount-dialog-title"
            className="max-h-full w-full max-w-sm overflow-y-auto rounded-[20px] bg-background p-5 text-foreground"
        >
            <h3 id="amount-dialog-title" className="text-base font-bold">
                {title}
            </h3>
            <div className="mt-2 text-sm leading-relaxed text-sub">{description}</div>
            <label className="mt-4 block text-[13px] text-sub">
                {label}
                <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={max}
                    step={1}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className="mt-1 h-12 w-full rounded-xl bg-field px-3 text-lg font-bold text-foreground"
                />
            </label>
            <div className="mt-5 flex gap-2.5">
                <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onClose}
                    className="h-12 flex-1 rounded-full border border-foreground text-[15px] font-bold disabled:opacity-50"
                >
                    やめる
                </button>
                <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onSubmit}
                    className="h-12 flex-1 rounded-full bg-action text-[15px] font-bold text-action-on disabled:opacity-50"
                >
                    {isSubmitting ? '処理しています' : submitLabel}
                </button>
            </div>
        </div>
    </div>
);
