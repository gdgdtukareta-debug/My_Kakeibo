import React from 'react';
import { MonthlyBalanceRecord } from '@/app/types';
import { categoryLabel, formatYen, placeOfCategory } from '@/lib/wallets';
import { PLACE_MARKS } from './walletStyles';

export type SpendingItem = { category: string; amount: number };

/** 今月の支出を、多い順に財布の色の棒で並べる */
export const SpendingBreakdown = ({ items }: { items: SpendingItem[] }) => {
    if (items.length === 0) return null;
    const sorted = [...items].sort((a, b) => b.amount - a.amount);
    const total = sorted.reduce((sum, item) => sum + item.amount, 0);

    return (
        <section>
            <div className="mb-2 flex items-baseline justify-between">
                <h2 className="text-base font-bold">今月使ったお金</h2>
                <span className="text-base font-bold">{formatYen(total)}</span>
            </div>
            <ul className="space-y-2.5">
                {sorted.map((item) => (
                    <li key={item.category}>
                        <div className="flex justify-between text-sm">
                            <span>{categoryLabel(item.category)}</span>
                            <span>{item.amount.toLocaleString('ja-JP')}</span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-field">
                            <div
                                className={`h-full min-w-2 rounded-full ${PLACE_MARKS[placeOfCategory(item.category)]}`}
                                style={{ width: `${(item.amount / sorted[0].amount) * 100}%` }}
                            />
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
};

/** 無制限モードで残している、給料日ごとの残高 */
export const MonthlyBalances = ({ records }: { records: MonthlyBalanceRecord[] }) => {
    if (records.length === 0) return null;
    return (
        <section>
            <h2 className="mb-1.5 text-base font-bold">これまでの月の残り</h2>
            <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-sm">
                    <thead className="text-[13px] text-sub">
                        <tr>
                            <th scope="col" className="py-1.5 text-left font-normal">
                                開始日
                            </th>
                            <th scope="col" className="py-1.5 text-right font-normal">
                                生活費
                            </th>
                            <th scope="col" className="py-1.5 text-right font-normal">
                                特別費
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {[...records].reverse().map((record, index) => (
                            <tr key={index} className="border-t border-line">
                                <td className="py-2.5 text-sub">{record.month}</td>
                                <td className={`py-2.5 text-right font-bold ${record.uncontrol < 0 ? 'text-alert' : ''}`}>
                                    {formatYen(record.uncontrol)}
                                </td>
                                <td className={`py-2.5 text-right font-bold ${record.control < 0 ? 'text-alert' : ''}`}>
                                    {formatYen(record.control)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
};
