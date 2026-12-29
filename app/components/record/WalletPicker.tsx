import React from 'react';
import { WALLET_NAMES, WalletId, formatShortYen, formatYen } from '@/lib/wallets';
import { WALLET_STYLES } from './walletStyles';

export type WalletSummary = {
    id: WalletId;
    amount: number;
    /** 残量（0〜100） */
    level: number;
    details: { label: string; amount: number }[];
};

type WalletPickerProps = {
    wallets: WalletSummary[];
    selected: WalletId;
    onSelect: (wallet: WalletId) => void;
};

const selectedSize = (text: string) => {
    if (text.length <= 8) return 'text-[38px]';
    if (text.length <= 10) return 'text-[27px]';
    return 'text-[23px]';
};

export const WalletPicker: React.FC<WalletPickerProps> = ({ wallets, selected, onSelect }) => (
    <div role="group" aria-label="どの財布を使うか" className="flex h-[200px] gap-2.5">
        {wallets.map((wallet) => {
            const isSelected = wallet.id === selected;
            const style = WALLET_STYLES[wallet.id];
            const fullAmount = formatYen(wallet.amount);
            return (
                <button
                    key={wallet.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${WALLET_NAMES[wallet.id]} ${fullAmount}`}
                    onClick={() => onSelect(wallet.id)}
                    style={{ flexGrow: isSelected ? 2.9 : 1 }}
                    className="flex min-w-0 basis-0 flex-col rounded-[20px] text-left transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none"
                >
                    <span className="pl-0.5 text-sm font-bold whitespace-nowrap">{WALLET_NAMES[wallet.id]}</span>
                    <span
                        className={`flex h-[46px] items-center pl-0.5 font-bold tracking-tight whitespace-nowrap ${
                            isSelected ? selectedSize(fullAmount) : 'text-[17px]'
                        } ${wallet.amount < 0 ? 'text-alert' : ''}`}
                    >
                        {isSelected ? fullAmount : formatShortYen(wallet.amount)}
                    </span>
                    <span className={`relative w-full flex-1 overflow-hidden rounded-[20px] ${style.soft}`}>
                        <span
                            className={`absolute inset-x-0 bottom-0 transition-[height] duration-500 motion-reduce:transition-none ${style.fill}`}
                            style={{ height: `${wallet.level}%` }}
                        />
                        {isSelected && (
                            <span className="absolute inset-x-3 bottom-3 flex flex-col text-[13px] leading-[1.75] whitespace-nowrap">
                                {wallet.details.map((detail) => (
                                    <span key={detail.label} className="flex justify-between gap-2">
                                        <span>{detail.label}</span>
                                        <span className="font-bold">{formatYen(detail.amount)}</span>
                                    </span>
                                ))}
                            </span>
                        )}
                    </span>
                </button>
            );
        })}
    </div>
);
