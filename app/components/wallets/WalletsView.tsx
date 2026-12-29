import React from 'react';
import { TargetItem } from '@/app/types';
import { WALLET_NAMES, WalletId, formatYen, walletLevel } from '@/lib/wallets';
import { WALLET_STYLES } from '../record/walletStyles';

type WalletsViewProps = {
    /** 毎月それぞれに分ける金額 */
    monthly: Record<WalletId | 'reserve', number>;
    life: { balance: number; allowance: number; isDaily: boolean };
    free: { balance: number; budget: number; spent: number };
    /** 給料日に余りが移る先 */
    surplusDestination: string;
    pool: TargetItem | null;
    onOpenPoolSettings?: () => void;
    onUsePartOfPool: () => void;
    onUseWholePool: () => void;
    invest: {
        stock: number;
        stockCount: number;
        stockProfit: number;
        trust: number;
        trustProfit: number;
        cash: number;
        cashForStock: number;
        reservedForTrust: number;
    };
    onOpenStocks: () => void;
    onUpdateTrustValue: () => void;
    onRecoverTrust: () => void;
    savedTotal: number;
    children: React.ReactNode;
};

const plain = (amount: number) => amount.toLocaleString('ja-JP');
const signed = (amount: number) => `${amount < 0 ? '−' : '+'}${plain(Math.abs(amount))}`;

/** 1割単位で割り切れるときは「5割」、そうでなければ「48%」 */
const share = (amount: number, total: number) => {
    const percent = Math.round((amount / total) * 100);
    return percent % 10 === 0 ? `${percent / 10}割` : `${percent}%`;
};

const Meter = ({ wallet, level, label }: { wallet: WalletId; level: number; label: string }) => (
    <div role="img" aria-label={label} className="mt-2 mb-1.5 h-3 overflow-hidden rounded-full bg-background">
        <div className={`h-full ${WALLET_STYLES[wallet].bar}`} style={{ width: `${level}%` }} />
    </div>
);

const WalletCard = ({
    wallet,
    amount,
    children,
}: {
    wallet: WalletId;
    amount: number;
    children: React.ReactNode;
}) => (
    <section className={`rounded-[22px] px-[18px] pt-4 pb-[18px] ${WALLET_STYLES[wallet].soft}`}>
        <div className="flex items-baseline justify-between">
            <h2 className="text-base font-bold">{WALLET_NAMES[wallet]}</h2>
            <span className={`text-[26px] font-bold tracking-tight ${amount < 0 ? 'text-alert' : ''}`}>
                {formatYen(amount)}
            </span>
        </div>
        {children}
    </section>
);

const TextButton = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
    <button type="button" onClick={onClick} className="h-11 text-[13px] underline underline-offset-4">
        {children}
    </button>
);

export const WalletsView: React.FC<WalletsViewProps> = ({
    monthly,
    life,
    free,
    surplusDestination,
    pool,
    onOpenPoolSettings,
    onUsePartOfPool,
    onUseWholePool,
    invest,
    onOpenStocks,
    onUpdateTrustValue,
    onRecoverTrust,
    savedTotal,
    children,
}) => {
    const monthlyTotal = monthly.life + monthly.free + monthly.invest;
    const investTotal = invest.stock + invest.trust + invest.cash;
    const lifeSpent = life.allowance - life.balance;
    const lifeLevel = walletLevel(life.balance, life.allowance);
    const freeLevel = walletLevel(free.balance, free.budget);
    const poolLevel = pool ? walletLevel(pool.currentAmount, pool.targetAmount) : 0;
    const isPoolReached = pool !== null && pool.targetAmount > 0 && pool.currentAmount >= pool.targetAmount;

    return (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:items-start md:gap-8">
            <div className="space-y-2.5">
                {monthlyTotal > 0 && (
                    <section className="px-1 pb-2">
                        <h2 className="mb-2 text-base font-bold">毎月 {plain(monthlyTotal)}円を3つに分ける</h2>
                        <div className="flex gap-[3px] overflow-hidden rounded-[14px] text-[13px] whitespace-nowrap">
                            {(['life', 'free', 'invest'] as const)
                                .filter((id) => monthly[id] > 0)
                                .map((id) => (
                                    <div
                                        key={id}
                                        style={{ flexGrow: monthly[id] }}
                                        className={`min-w-[72px] basis-0 rounded px-2.5 py-2 ${WALLET_STYLES[id].fill}`}
                                    >
                                        <span className="block">{WALLET_NAMES[id]}</span>
                                        <span className="block font-bold">{share(monthly[id], monthlyTotal)}</span>
                                        <span className="block">{plain(monthly[id])}</span>
                                    </div>
                                ))}
                        </div>
                        {monthly.reserve > 0 && (
                            <p className="mt-2 text-[13px] text-sub">
                                このほかに、毎月 {plain(monthly.reserve)}円を備えに入れます
                            </p>
                        )}
                    </section>
                )}

                <WalletCard wallet="life" amount={life.balance}>
                    <Meter wallet="life" level={lifeLevel} label={`予算の${Math.floor(lifeLevel)}%が残っています`} />
                    <p className="text-[13px]">
                        {life.balance < 0
                            ? '使いすぎた分は、次の月の予算から引かれます'
                            : `${life.isDaily ? '今日までに' : ''}使った ${plain(lifeSpent)}円。余りは給料日に${surplusDestination}へ`}
                    </p>
                </WalletCard>

                <WalletCard wallet="free" amount={free.balance}>
                    <Meter wallet="free" level={freeLevel} label={`予算の${Math.floor(freeLevel)}%が残っています`} />
                    <p className="text-[13px]">
                        {free.balance < 0
                            ? '使いすぎた分は、次の月の予算から引かれます'
                            : `自由に使えるお金。使った ${plain(free.spent)}円`}
                    </p>
                    {pool ? (
                        <div className="mt-3.5 border-t border-free-fill pt-3">
                            <div className="flex items-baseline justify-between gap-3">
                                <h3 className="font-bold">取り置き：{pool.name || '名前なし'}</h3>
                                <span className="text-lg font-bold">{formatYen(pool.currentAmount)}</span>
                            </div>
                            <Meter wallet="free" level={poolLevel} label={`目標の${Math.floor(poolLevel)}%`} />
                            <p className="text-[13px]">
                                {isPoolReached
                                    ? `目標の ${plain(pool.targetAmount)}円に届きました`
                                    : pool.targetAmount > 0
                                    ? `目標 ${plain(pool.targetAmount)}円`
                                    : '目標額はまだ決めていません'}
                            </p>
                            {pool.currentAmount > 0 && (
                                <div className="mt-3 flex gap-2">
                                    <button
                                        type="button"
                                        onClick={onUsePartOfPool}
                                        className="h-11 flex-1 rounded-full border border-foreground text-[15px] font-bold"
                                    >
                                        一部を使う
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onUseWholePool}
                                        className="h-11 flex-1 rounded-full bg-action text-[15px] font-bold text-action-on"
                                    >
                                        全部使う
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        onOpenPoolSettings && (
                            <div className="mt-3.5 border-t border-free-fill pt-3">
                                <p className="text-[13px]">旅行や家電など、目的のあるお金を取り置きできます</p>
                                <TextButton onClick={onOpenPoolSettings}>設定で取り置きを作る</TextButton>
                            </div>
                        )
                    )}
                </WalletCard>
            </div>

            <div className="space-y-2.5">
                <WalletCard wallet="invest" amount={investTotal}>
                    <div className="mt-3 grid grid-cols-[44px_minmax(0,1fr)] gap-3.5">
                        <div aria-hidden="true" className="flex flex-col gap-[3px] overflow-hidden rounded-[14px] bg-background">
                            {[
                                [invest.stock, 'bg-invest-stock'],
                                [invest.trust, 'bg-invest-trust'],
                                [invest.cash, 'bg-invest-fill'],
                            ].map(
                                ([amount, color]) =>
                                    Number(amount) > 0 && (
                                        <span key={color} className={`basis-0 ${color}`} style={{ flexGrow: Number(amount) }} />
                                    )
                            )}
                        </div>
                        <div className="divide-y divide-invest-fill">
                            <InvestRow
                                color="bg-invest-stock"
                                name="株"
                                amount={invest.stock}
                                note={invest.stockCount > 0 ? `${invest.stockCount}銘柄、損益 ${signed(invest.stockProfit)}` : 'まだありません'}
                            >
                                <TextButton onClick={onOpenStocks}>株を見る</TextButton>
                            </InvestRow>
                            <InvestRow
                                color="bg-invest-trust"
                                name="投資信託"
                                amount={invest.trust}
                                note={`損益 ${signed(invest.trustProfit)}`}
                            >
                                <TextButton onClick={onUpdateTrustValue}>評価額を更新</TextButton>
                                {invest.trust > 0 && <TextButton onClick={onRecoverTrust}>待機へ戻す</TextButton>}
                            </InvestRow>
                            <InvestRow
                                color="bg-invest-fill"
                                name="待機"
                                amount={invest.cash}
                                note={
                                    invest.reservedForTrust > 0
                                        ? `株に使える ${plain(invest.cashForStock)}円（積立の予定 ${plain(invest.reservedForTrust)}円）`
                                        : '株と投資信託を買うお金'
                                }
                            />
                        </div>
                    </div>
                </WalletCard>

                <div className="pt-3">{children}</div>

                <p className="flex items-baseline justify-between px-1 pt-3 text-sm">
                    <span className="text-sub">投資・取り置き・備えの合計</span>
                    <span className="text-base font-bold">{formatYen(savedTotal)}</span>
                </p>
            </div>
        </div>
    );
};

const InvestRow = ({
    color,
    name,
    amount,
    note,
    children,
}: {
    color: string;
    name: string;
    amount: number;
    note: string;
    children?: React.ReactNode;
}) => (
    <div className="py-2.5 first:pt-0 last:pb-0">
        <div className="flex items-baseline justify-between gap-2">
            <h3 className="flex items-center gap-2 font-bold whitespace-nowrap">
                <span aria-hidden="true" className={`h-3 w-3 rounded ${color}`} />
                {name}
            </h3>
            <span className={`text-[17px] font-bold ${amount < 0 ? 'text-alert' : ''}`}>{formatYen(amount)}</span>
        </div>
        <p className="text-[13px]">{note}</p>
        {children && <div className="-mb-2 flex gap-4">{children}</div>}
    </div>
);
