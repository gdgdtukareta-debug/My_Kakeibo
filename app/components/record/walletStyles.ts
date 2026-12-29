import type { MoneyPlace, WalletId } from '@/lib/wallets';

export const WALLET_STYLES: Record<
    WalletId,
    { soft: string; fill: string; button: string; line: string; bar: string }
> = {
    life: {
        soft: 'bg-life-soft',
        fill: 'bg-life-fill',
        button: 'bg-life-strong text-life-on',
        line: 'border-life-strong',
        bar: 'bg-life-strong',
    },
    free: {
        soft: 'bg-free-soft',
        fill: 'bg-free-fill',
        button: 'bg-free-strong text-free-on',
        line: 'border-free-strong',
        bar: 'bg-free-strong',
    },
    invest: {
        soft: 'bg-invest-soft',
        fill: 'bg-invest-fill',
        button: 'bg-invest-strong text-invest-on',
        line: 'border-invest-strong',
        bar: 'bg-invest-strong',
    },
};

/** 印や棒に使う濃い色。備えの紺はダークの背景に沈むため、明るい方を使う */
export const PLACE_MARKS: Record<MoneyPlace, string> = {
    life: WALLET_STYLES.life.bar,
    free: WALLET_STYLES.free.bar,
    invest: WALLET_STYLES.invest.bar,
    reserve: 'bg-reserve dark:bg-reserve-fill',
};
