import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketQuote, StockItem } from '../app/types';
import { buildEnrichedStock } from './financeUtils';
import { groupStocks, stockReason } from './stockDisplay';

const item = (over: Partial<StockItem>): StockItem => ({
    id: over.symbol ?? '1',
    sheetTarget: 'held',
    type: '国内株式',
    symbol: '1000',
    isUS: false,
    currency: 'JPY',
    name: 'テスト',
    account: '',
    shares: 10,
    sharesUnit: '株',
    avgPrice: 1000,
    priceUnit: '円',
    dividend: 0,
    isTarget: true,
    memo: '',
    probeLow: null,
    probeHigh: null,
    coreLow: null,
    coreHigh: null,
    strategyFloors: [],
    sector: '',
    purchaseDate: '',
    exitPrice: null,
    ...over,
});
const quote = (currentPrice: number): MarketQuote => ({
    currentPrice,
    week52High: 2000,
    week52Low: 500,
    priceChange: 0,
    priceChangePercent: 0,
    isError: false,
});
const stock = (over: Partial<StockItem>, price = 1000) => buildEnrichedStock(item(over), quote(price), 150);

test('保有株を次にすることごとに分け、すべての銘柄をどこかに入れる', () => {
    const stocks = [
        stock({ symbol: '1001', exitPrice: 1100 }),
        stock({ symbol: '1002', strategyFloors: ['2F'], isTarget: false }, 1300),
        stock({ symbol: '1003', coreLow: 900, coreHigh: 1050 }),
        stock({ symbol: '1004', probeHigh: 980 }),
        stock({ symbol: '1005' }),
        stock({ symbol: '1006', isTarget: false }),
    ];
    const groups = groupStocks(stocks);
    assert.deepEqual(
        groups.map((g) => [g.id, g.stocks.map((s) => s.symbol)]),
        [
            ['review', ['1001', '1002']],
            ['buy', ['1003']],
            ['near', ['1004']],
            ['wait', ['1005']],
            ['off', ['1006']],
        ]
    );
});

test('理由は分け方と同じ判定から作る', () => {
    assert.equal(stockReason(stock({ exitPrice: 1100 })), '撤退の目安 ¥1,100 まで下がった');
    assert.equal(stockReason(stock({ strategyFloors: ['2F'] }, 1300)), '出口の目安+20%に届いた');
    assert.equal(stockReason(stock({ coreLow: 900, coreHigh: 1050 })), '本命の範囲に入った');
    assert.equal(stockReason(stock({ coreLow: 1100, coreHigh: 1200 })), '本命の範囲より安い');
    assert.equal(stockReason(stock({ isTarget: false })), '10株を保有');
});

test('検討中の銘柄は買い増しの対象かどうかに関係なく、値段で分ける', () => {
    const watch = stock({ sheetTarget: 'watch', isTarget: false, probeHigh: 1050 });
    assert.equal(groupStocks([watch])[0].id, 'buy');
    assert.equal(stockReason(watch), '打診買いの範囲に入った');
});
