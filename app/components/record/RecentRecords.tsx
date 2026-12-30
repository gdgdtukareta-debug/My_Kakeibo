import React, { useState } from 'react';
import { Transaction } from '@/app/types';
import { categoryLabel, describeRecordDay, isIncoming, placeOfCategory } from '@/lib/wallets';
import { PLACE_MARKS } from './walletStyles';

const INITIAL_COUNT = 5;

type RecentRecordsProps = {
    history: Transaction[];
    /** history の並び順での位置を渡す */
    onEdit: (index: number) => void;
};

export const RecentRecords: React.FC<RecentRecordsProps> = ({ history, onEdit }) => {
    const [showAll, setShowAll] = useState(false);
    const items = showAll ? history : history.slice(0, INITIAL_COUNT);

    return (
        <section>
            <h2 className="mb-1.5 text-base font-bold">最近の記録</h2>
            {history.length === 0 && (
                <p className="py-3 text-sm text-sub">まだ記録がありません。金額を入れて記録すると、ここに並びます。</p>
            )}
            <ul>
                {items.map((item, index) => {
                    const day = describeRecordDay(item.date);
                    const isSameDay = index > 0 && describeRecordDay(items[index - 1].date) === day;
                    const amount = `${isIncoming(item) ? '+' : ''}${item.amount.toLocaleString('ja-JP')}`;
                    const label = categoryLabel(item.category, Boolean(item.stockSymbol));
                    const note = item.memo || (item.type === 'transfer' ? '振替' : '');
                    return (
                        <li key={index}>
                            <button
                                type="button"
                                onClick={() => onEdit(index)}
                                aria-label={`${day} ${label} ${note} ${amount}円を編集`}
                                className="-mx-2 grid min-h-[46px] w-[calc(100%+16px)] grid-cols-[44px_10px_auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-2 text-left hover:bg-field"
                            >
                                <span className="text-[13px] text-sub">{isSameDay ? '' : day}</span>
                                <span className={`h-2.5 w-2.5 rounded-full ${PLACE_MARKS[placeOfCategory(item.category)]}`} />
                                <span className="text-[15px]">{label}</span>
                                <span className="truncate text-[13px] text-sub">{note}</span>
                                <span className="text-base font-bold">{amount}</span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            {history.length > INITIAL_COUNT && (
                <button
                    type="button"
                    onClick={() => setShowAll(!showAll)}
                    className="mt-1 h-11 text-sm text-sub underline underline-offset-4"
                >
                    {showAll ? '5件に戻す' : `${history.length}件すべて見る`}
                </button>
            )}
        </section>
    );
};
