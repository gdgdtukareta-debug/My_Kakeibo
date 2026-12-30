import type { AppMode, DividendSettings, SurplusAction, Transaction } from '../app/types';

/** 3つの財布 */
export type WalletId = 'life' | 'free' | 'invest';
/** 財布の外に置く「備え」（生活防衛資金）を含めた、お金の置き場所 */
export type MoneyPlace = WalletId | 'reserve';

export const WALLET_NAMES: Record<WalletId, string> = {
    life: '生活費',
    free: '特別費',
    invest: '投資',
};

const CATEGORY_PLACES: Record<string, MoneyPlace> = {
    特別支出: 'free',
    コントロール: 'free',
    プール金利用: 'free',
    積立取崩: 'free',
    投資: 'invest',
    配当金: 'invest',
    臨時収入: 'invest',
    貯金: 'invest',
    投資回収: 'invest',
    生活防衛へ: 'reserve',
    生活防衛利用: 'reserve',
};

/** 残高計算と同じく、特定の財布に属さないカテゴリはすべて生活費として扱う */
export function placeOfCategory(category: string): MoneyPlace {
    return CATEGORY_PLACES[category] ?? 'life';
}

// 保存データのカテゴリ名は変えず、画面に出す名前だけを読み替える
const CATEGORY_LABELS: Record<string, string> = {
    プール金利用: '取り置きを使う',
    // 新しくは選べない。過去の記録を表示・編集するために残す
    積立取崩: '特別費に足す',
    投資: '投信を買う',
    投資回収: '投信を売る',
    貯金: '待機から出す',
    生活防衛へ: '備えに入れる',
    生活防衛利用: '備えを使う',
};

// 株と投資信託は同じカテゴリ名で保存され、株の記録だけが銘柄コードを持つ
const STOCK_LABELS: Record<string, string> = {
    投資: '株を買う',
    投資回収: '株を売る',
};

export function categoryLabel(category: string, isStock = false): string {
    return (isStock ? STOCK_LABELS[category] : undefined) ?? CATEGORY_LABELS[category] ?? category;
}

const CATEGORY_HINTS: Record<string, string> = {
    プール金利用: '取り置きだけが減り、特別費の残高は減りません。',
    投資: '待機が減り、投資信託が同じ額だけ増えます。',
    投資回収: '投資信託が減り、待機が同じ額だけ増えます。',
    貯金: '待機のお金を、預金など3つの財布の外へ出します。',
};

/** 名前だけでは、どのお金が動くか分かりにくいカテゴリの説明 */
export function categoryHint(category: string): string | undefined {
    return CATEGORY_HINTS[category];
}

/**
 * 記録画面で財布ごとに選べるカテゴリ。備えの出し入れは資産画面だけで行う。
 * 臨時収入は特別費と投資の両方に出し、どちらから記録しても設定どおりの行き先に入る
 */
export function walletCategories(wallet: WalletId, options: { isTactics: boolean; hasPool: boolean }): string[] {
    if (wallet === 'life') {
        return options.isTactics ? ['アンコントロール'] : ['食費', '日用品', '趣味', '仕事', 'その他'];
    }
    if (wallet === 'free') {
        return [
            options.isTactics ? 'コントロール' : '特別支出',
            ...(options.hasPool ? ['プール金利用'] : []),
            '臨時収入',
        ];
    }
    return ['投資', '投資回収', '配当金', '臨時収入', '貯金'];
}

/** 選択中として見せる財布。モードの切り替えなどでカテゴリだけ変わったときは、カテゴリの財布に合わせる */
export function walletForSelection(picked: WalletId, pickedCategories: string[], category: string): WalletId {
    if (pickedCategories.includes(category)) return picked;
    const place = placeOfCategory(category);
    return place === 'reserve' ? 'life' : place;
}

export type RecordRouting = {
    appMode: AppMode;
    dividendSettings: DividendSettings;
    surplusAction: SurplusAction;
    hasPool: boolean;
};

/** 記録ボタンの文言。handlePayment が実際に動かすお金と一致させること */
export function recordActionLabel(category: string, routing: RecordRouting): string {
    switch (category) {
        case '特別支出':
        case 'コントロール':
            return '特別費から記録する';
        case 'プール金利用':
            return '取り置きから記録する';
        case '投資':
            return '投資信託を買った記録をつける';
        case '投資回収':
            return '投資信託を売った記録をつける';
        case '貯金':
            return '待機から出す';
        case '配当金':
            if (routing.dividendSettings.mode !== 'split') return '待機に入れる';
            return routing.dividendSettings.otherTarget === 'defense'
                ? '待機と備えに分けて入れる'
                : '待機と取り置きに分けて入れる';
        case '臨時収入':
            return routing.appMode === 'technical' && routing.hasPool && routing.surplusAction === 'target'
                ? '待機と取り置きに分けて入れる'
                : '待機に入れる';
        case '生活防衛へ':
            return '備えに入れる';
        case '生活防衛利用':
            return '備えから記録する';
        default:
            return '生活費から記録する';
    }
}

export function isIncoming(item: Pick<Transaction, 'category' | 'type'>): boolean {
    return item.type === 'income' || ['臨時収入', '配当金', '投資回収', '積立取崩'].includes(item.category);
}

export function formatYen(amount: number): string {
    return `${amount < 0 ? '−' : ''}¥${Math.abs(amount).toLocaleString('ja-JP')}`;
}

/** 幅の狭い場所用。10万以上は万・億に丸める（多く見せないよう切り捨て） */
export function formatShortYen(amount: number): string {
    const sign = amount < 0 ? '−' : '';
    const abs = Math.abs(amount);
    if (abs < 100_000) return sign + abs.toLocaleString('ja-JP');
    const [unit, name] = abs < 100_000_000 ? [10_000, '万'] : [100_000_000, '億'];
    const value = abs / unit;
    const digits = value < 100 ? 1 : 0;
    const factor = 10 ** digits;
    return `${sign}${(Math.floor(value * factor) / factor).toFixed(digits)}${name}`;
}

/** 財布に残っている割合（0〜100）。予算がないときは、残高があれば満タンとする */
export function walletLevel(balance: number, budget: number): number {
    if (balance <= 0) return 0;
    if (budget <= 0) return 100;
    return Math.min(100, (balance / budget) * 100);
}

/** 備えが何か月分の支出にあたるか。小数第1位で切り捨て */
export function reserveMonths(reserve: number, monthlyExpense: number): number | null {
    if (monthlyExpense <= 0) return null;
    return Math.floor((reserve / monthlyExpense) * 10) / 10;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

export function toDateInputValue(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** 日付欄の値（YYYY-MM-DD）を「今日 12/29」のように読みやすくする */
export function describeInputDate(value: string, today: Date): string {
    const [y, m, d] = value.split('-').map(Number);
    if (!y || !m || !d) return '日付を選ぶ';
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (value === toDateInputValue(today)) return `今日 ${m}/${d}`;
    if (value === toDateInputValue(yesterday)) return `昨日 ${m}/${d}`;
    const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
    return `${y === today.getFullYear() ? '' : `${y}/`}${m}/${d} ${weekday}`;
}

export function describeRecordDay(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return `${date.getDate()} ${WEEKDAYS[date.getDay()]}`;
}

export const MAX_RESERVE_AMOUNT = 1_000_000_000;

export type ReserveMove = {
    mode: 'deposit' | 'withdraw';
    amount: number;
    memo: string;
    /** 入れるときのお金の出どころ。outside は3つの財布の外（ボーナスなど） */
    source: 'outside' | 'investCash';
};

/** 備えを動かした後の残高。待機が減るのは、待機から移すときだけ */
export function applyReserveMove(
    move: ReserveMove,
    current: { reserve: number; investCash: number }
): { reserve: number; investCash: number } {
    if (!Number.isFinite(move.amount) || move.amount <= 0 || move.amount > MAX_RESERVE_AMOUNT) {
        return { ...current };
    }
    if (move.mode === 'withdraw') {
        if (move.amount > current.reserve) return { ...current };
        return { ...current, reserve: current.reserve - move.amount };
    }
    if (move.source === 'investCash' && move.amount > current.investCash) {
        return { ...current };
    }
    return {
        reserve: current.reserve + move.amount,
        investCash: move.source === 'investCash' ? current.investCash - move.amount : current.investCash,
    };
}

/** 実行する前に、動かした後の状態か、実行できない理由を伝える */
export function previewReserveMove(
    move: ReserveMove,
    current: { reserve: number; investCash: number; monthlyExpense: number }
): { canSubmit: boolean; message: string } {
    if (!Number.isFinite(move.amount) || move.amount <= 0) return { canSubmit: false, message: '' };
    if (move.amount > MAX_RESERVE_AMOUNT || !Number.isFinite(current.reserve + move.amount)) {
        return {
            canSubmit: false,
            message: `一度に入力できる上限（${formatYen(MAX_RESERVE_AMOUNT)}）を超えています`,
        };
    }
    if (move.mode === 'withdraw' && move.amount > current.reserve) {
        return { canSubmit: false, message: `備えの残高を超えています。${formatYen(current.reserve)}以下にしてください` };
    }
    if (move.mode === 'deposit' && move.source === 'investCash' && move.amount > current.investCash) {
        return { canSubmit: false, message: `待機の残高を超えています。${formatYen(current.investCash)}以下にしてください` };
    }
    const next = applyReserveMove(move, current);
    const months = reserveMonths(next.reserve, current.monthlyExpense);
    const amountAndMonths = `${formatYen(next.reserve)}${months === null ? '' : `、${months.toFixed(1)}か月分`}`;
    if (move.mode === 'withdraw') return { canSubmit: true, message: `残りは${amountAndMonths}になります` };
    const cash = move.source === 'investCash' ? `。待機は${formatYen(next.investCash)}に減ります` : 'になります';
    return { canSubmit: true, message: `備えは${amountAndMonths}${cash}` };
}
