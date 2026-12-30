import React from 'react';
import { categoryLabel } from '@/lib/wallets';

type EditTransactionModalProps = {
    editForm: { amount: number; category: string; memo: string; date: string };
    setEditForm: (form: { amount: number; category: string; memo: string; date: string }) => void;
    currentCategories: string[];
    isStock: boolean;
    handleUpdateTransaction: () => void;
    setIsEditModalOpen: (val: boolean) => void;
    onDelete: () => void;
    isSubmitting?: boolean;
};

const FIELD = 'mt-1 h-12 w-full rounded-xl bg-field px-3 text-base text-foreground';

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
    editForm,
    setEditForm,
    currentCategories,
    isStock,
    handleUpdateTransaction,
    setIsEditModalOpen,
    onDelete,
    isSubmitting = false,
}) => {
    const options = currentCategories.includes(editForm.category)
        ? currentCategories
        : [editForm.category, ...currentCategories];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="edit-record-title"
                className="max-h-full w-full max-w-sm overflow-y-auto rounded-[20px] bg-background p-5 text-foreground"
            >
                <div className="mb-4 flex items-center justify-between">
                    <h3 id="edit-record-title" className="text-base font-bold">
                        記録を直す
                    </h3>
                    <button type="button" disabled={isSubmitting} onClick={onDelete} className="-mr-2 h-11 px-2 text-sm font-bold text-alert disabled:opacity-50">
                        削除する
                    </button>
                </div>
                <div className="space-y-4">
                    <label className="block text-[13px] text-sub">
                        金額
                        <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={1000000000}
                            step={1}
                            className={`${FIELD} font-bold`}
                            value={editForm.amount || ''}
                            onChange={(e) => setEditForm({ ...editForm, amount: Number(e.target.value) })}
                        />
                    </label>
                    <label className="block text-[13px] text-sub">
                        日付
                        <input
                            type="date"
                            className={FIELD}
                            value={editForm.date}
                            onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                        />
                    </label>
                    <label className="block text-[13px] text-sub">
                        カテゴリ
                        <select
                            className={FIELD}
                            value={editForm.category}
                            onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                        >
                            {options.map((c) => (
                                <option key={c} value={c}>
                                    {categoryLabel(c, isStock)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="block text-[13px] text-sub">
                        メモ
                        <input
                            type="text"
                            maxLength={200}
                            className={FIELD}
                            value={editForm.memo}
                            onChange={(e) => setEditForm({ ...editForm, memo: e.target.value.slice(0, 200) })}
                        />
                    </label>
                    <div className="flex gap-2.5 pt-2">
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => setIsEditModalOpen(false)}
                            className="h-12 flex-1 rounded-full border border-foreground text-[15px] font-bold disabled:opacity-50"
                        >
                            やめる
                        </button>
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={handleUpdateTransaction}
                            className="h-12 flex-1 rounded-full bg-action text-[15px] font-bold text-action-on disabled:opacity-50"
                        >
                            {isSubmitting ? '保存しています' : '保存する'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
