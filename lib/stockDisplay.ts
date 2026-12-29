import type { EnrichedStock, ZoneEvaluation } from '../app/types';
import { formatNativePrice, formatPct, getHeldActionPriority } from './financeUtils';

export type StockGroup = {
    id: 'review' | 'buy' | 'near' | 'wait' | 'off';
    title: string;
    stocks: EnrichedStock[];
};

const GROUP_TITLES: Record<StockGroup['id'], string> = {
    review: '見直す',
    buy: '買い時',
    near: 'もうすぐ買い時',
    wait: '様子を見る',
    off: '買い増しの対象外',
};

const GROUP_ORDER: StockGroup['id'][] = ['review', 'buy', 'near', 'wait', 'off'];

function groupIdOf(stock: EnrichedStock): StockGroup['id'] {
    if (stock.sheetTarget === 'held') {
        const priority = getHeldActionPriority(stock);
        if (priority <= 2) return 'review';
        if (priority <= 4) return 'buy';
        if (priority === 5) return 'near';
        return priority === 7 ? 'off' : 'wait';
    }
    if (stock.lineStatus === 'core_in' || stock.lineStatus === 'probe_in') return 'buy';
    if (stock.lineStatus === 'core_near' || stock.lineStatus === 'probe_near') return 'near';
    return 'wait';
}

/** 並び順を保ったまま、次にすることごとに分ける */
export function groupStocks(stocks: EnrichedStock[]): StockGroup[] {
    return GROUP_ORDER.map((id) => ({
        id,
        title: GROUP_TITLES[id],
        stocks: stocks.filter((s) => groupIdOf(s) === id),
    })).filter((group) => group.stocks.length > 0);
}

const reached = (name: string, zone: ZoneEvaluation) =>
    zone.status === 'below' ? `${name}の範囲より安い` : `${name}の範囲に入った`;

function lineReason(stock: EnrichedStock): string {
    switch (stock.lineStatus) {
        case 'core_in':
            return reached('本命', stock.coreZone);
        case 'probe_in':
            return reached('打診買い', stock.probeZone);
        case 'core_near':
            return `本命まであと${formatPct(stock.coreZone.distancePct, 1)}`;
        case 'probe_near':
            return `打診買いまであと${formatPct(stock.probeZone.distancePct, 1)}`;
        case 'far':
            return `買いたい値段まであと${formatPct(stock.nearestLineDistancePct, 1)}`;
        case 'unknown':
            return '株価を取得できていません';
        default:
            return '買いたい値段が未設定';
    }
}

/** その銘柄がいまの分け方に入っている理由 */
export function stockReason(stock: EnrichedStock): string {
    if (stock.sheetTarget !== 'held') return lineReason(stock);
    switch (getHeldActionPriority(stock)) {
        case 0:
            return `撤退の目安 ${formatNativePrice(stock.exitPrice, stock.isUS)} まで下がった`;
        case 1:
            return '出口の目安+20%に届いた';
        case 2:
            return '買ってから3年たった';
        case 7:
            return stock.isPriceError ? '株価を取得できていません' : `${stock.shares}${stock.sharesUnit}を保有`;
        default:
            return lineReason(stock);
    }
}
