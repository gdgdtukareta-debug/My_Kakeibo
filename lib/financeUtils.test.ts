import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

import type { EnrichedStock, LineStatus, MarketFilter, MarketQuote, StockItem } from '../app/types';
import {
    MAX_MONEY_JPY,
    MAX_STOCK_PRICE,
    buildEnrichedStock,
    calcFinanceNavBadgeCount,
    calculateNisaReservedAmount,
    countHeldTargetLineHits,
    countWatchLineHits,
    escapeCsvCell,
    formatCsvDate,
    getHeldActionPriority,
    hasHeldSellOrReviewAlert,
    isAllowedGasRedirectUrl,
    isForeignStock,
    isLineHitStatus,
    isValidGasWebAppUrl,
    matchesMarketFilter,
    parseOptionalNumber,
    parseOptionalPrice,
    sanitizeForFirestore,
    sortHeldStocks,
    splitHeldStocksForDisplay,
    splitMemoUrls,
} from './financeUtils';

function makeStock(overrides: Partial<StockItem> = {}): StockItem {
    return {
        id: 'test-stock-1',
        sheetTarget: 'held',
        type: '国内株式',
        symbol: '8306',
        isUS: false,
        currency: 'JPY',
        name: 'テスト銘柄',
        account: '特定',
        shares: 100,
        sharesUnit: '株',
        avgPrice: 1000,
        priceUnit: '円',
        dividend: 40,
        isTarget: true,
        memo: '',
        probeLow: null,
        probeHigh: null,
        coreLow: null,
        coreHigh: null,
        strategyFloors: ['1F'],
        sector: '銀行業',
        purchaseDate: '2024-06-01',
        exitPrice: null,
        ...overrides,
    };
}

function makeQuote(currentPrice: number, overrides: Partial<MarketQuote> = {}): MarketQuote {
    return {
        currentPrice,
        week52High: currentPrice * 1.2,
        week52Low: currentPrice * 0.8,
        priceChange: 0,
        priceChangePercent: 0,
        isError: false,
        ...overrides,
    };
}

function makeEnriched(
    stockOverrides: Partial<StockItem> = {},
    currentPrice = 1000,
    quoteOverrides: Partial<MarketQuote> | null = {},
    usdJpy = 150
): EnrichedStock {
    const stock = makeStock(stockOverrides);
    const quote = quoteOverrides === null ? undefined : makeQuote(currentPrice, quoteOverrides);
    return buildEnrichedStock(stock, quote, usdJpy);
}

describe('R2: ライン到達判定とバッジ集計', () => {
    test('isLineHitStatus は core_in と probe_in のみ true を返す', () => {
        const hitStatuses: LineStatus[] = ['core_in', 'probe_in'];
        const nonHitStatuses: LineStatus[] = ['core_near', 'probe_near', 'far', 'no_zone', 'unknown'];

        for (const s of hitStatuses) {
            assert.equal(isLineHitStatus(s), true, `${s} should be a hit`);
        }
        for (const s of nonHitStatuses) {
            assert.equal(isLineHitStatus(s), false, `${s} should not be a hit`);
        }
    });

    test('countHeldTargetLineHits は isTarget === true かつ core_in / probe_in のみカウントする', () => {
        const coreInTarget = makeEnriched(
            { id: 'h1', symbol: '8306', isTarget: true, coreLow: 950, coreHigh: 1050 },
            1000
        );
        const probeInTarget = makeEnriched(
            { id: 'h2', symbol: '8316', isTarget: true, probeLow: 950, probeHigh: 1050, coreLow: 800, coreHigh: 850 },
            1000
        );
        const belowCoreTarget = makeEnriched(
            { id: 'h3', symbol: '9432', isTarget: true, coreLow: 950, coreHigh: 1050 },
            900
        );

        // isTarget === false は価格がライン内でも除外される
        const coreInNonTarget = makeEnriched(
            { id: 'h4', symbol: '7203', isTarget: false, coreLow: 950, coreHigh: 1050 },
            1000
        );
        const probeInNonTarget = makeEnriched(
            { id: 'h5', symbol: '7267', isTarget: false, probeLow: 950, probeHigh: 1050 },
            1000
        );

        // near / far / no_zone は除外される
        const coreNearTarget = makeEnriched(
            { id: 'h6', symbol: '8058', isTarget: true, coreLow: 900, coreHigh: 970 },
            1000 // (1000-970)/1000 = 3% -> core_near
        );
        const probeNearTarget = makeEnriched(
            { id: 'h7', symbol: '8001', isTarget: true, probeLow: 900, probeHigh: 970 },
            1000
        );
        const farTarget = makeEnriched(
            { id: 'h8', symbol: '8031', isTarget: true, probeLow: 700, probeHigh: 800, coreLow: 600, coreHigh: 650 },
            1000
        );
        const noZoneTarget = makeEnriched(
            { id: 'h9', symbol: '8002', isTarget: true },
            1000
        );

        assert.equal(coreInTarget.lineStatus, 'core_in');
        assert.equal(probeInTarget.lineStatus, 'probe_in');
        assert.equal(belowCoreTarget.lineStatus, 'core_in');
        assert.equal(coreInNonTarget.lineStatus, 'core_in');
        assert.equal(probeInNonTarget.lineStatus, 'probe_in');
        assert.equal(coreNearTarget.lineStatus, 'core_near');
        assert.equal(probeNearTarget.lineStatus, 'probe_near');
        assert.equal(farTarget.lineStatus, 'far');
        assert.equal(noZoneTarget.lineStatus, 'no_zone');

        const count = countHeldTargetLineHits([
            coreInTarget,
            probeInTarget,
            belowCoreTarget,
            coreInNonTarget,
            probeInNonTarget,
            coreNearTarget,
            probeNearTarget,
            farTarget,
            noZoneTarget,
        ]);
        assert.equal(count, 3);
    });

    test('countHeldTargetLineHits は株価エラー時 (isPriceError === true -> unknown) を除外する', () => {
        // avgPrice がゾーン内にあっても、quote がエラーまたは未取得なら unknown となりカウントしない
        const errorQuoteStock = makeEnriched(
            { id: 'e1', symbol: '8306', isTarget: true, avgPrice: 1000, coreLow: 950, coreHigh: 1050 },
            1000,
            { isError: true }
        );
        const missingQuoteStock = makeEnriched(
            { id: 'e2', symbol: '8316', isTarget: true, avgPrice: 1000, probeLow: 950, probeHigh: 1050 },
            1000,
            null
        );

        assert.equal(errorQuoteStock.isPriceError, true);
        assert.equal(errorQuoteStock.lineStatus, 'unknown');
        assert.equal(missingQuoteStock.isPriceError, true);
        assert.equal(missingQuoteStock.lineStatus, 'unknown');
        assert.equal(countHeldTargetLineHits([errorQuoteStock, missingQuoteStock]), 0);
    });

    test('打診・本命の両方を満たす株価でも1銘柄1件としてカウントされる（二重カウントなし）', () => {
        const bothZonesHit = makeEnriched(
            {
                id: 'dup1',
                symbol: '2914',
                isTarget: true,
                probeLow: 950,
                probeHigh: 1100,
                coreLow: 900,
                coreHigh: 1050,
            },
            1000
        );

        assert.equal(bothZonesHit.probeZone.status, 'in');
        assert.equal(bothZonesHit.coreZone.status, 'in');
        assert.equal(bothZonesHit.lineStatus, 'core_in');
        assert.equal(countHeldTargetLineHits([bothZonesHit]), 1);
    });

    test('countWatchLineHits は isTarget の値に関わらず core_in / probe_in をカウントする', () => {
        const watchCoreInFlagFalse = makeEnriched(
            { id: 'w1', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: false, coreLow: 900, coreHigh: 1050 },
            1000
        );
        const watchProbeInFlagTrue = makeEnriched(
            { id: 'w2', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: true, probeLow: 900, probeHigh: 1050 },
            1000
        );
        const watchNear = makeEnriched(
            { id: 'w3', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: true, coreLow: 900, coreHigh: 970 },
            1000
        );
        const watchError = makeEnriched(
            { id: 'w4', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: true, coreLow: 900, coreHigh: 1050 },
            1000,
            { isError: true }
        );

        assert.equal(countWatchLineHits([watchCoreInFlagFalse, watchProbeInFlagTrue, watchNear, watchError]), 2);
    });

    test('calcFinanceNavBadgeCount は 保有(買い増し対象)到達件数 + 検討銘柄到達件数 を返す', () => {
        const held = [
            makeEnriched({ id: 'h1', isTarget: true, coreLow: 950, coreHigh: 1050 }, 1000), // hit
            makeEnriched({ id: 'h2', isTarget: true, probeLow: 950, probeHigh: 1050 }, 1000), // hit
            makeEnriched({ id: 'h3', isTarget: false, coreLow: 950, coreHigh: 1050 }, 1000), // excluded (non-target)
            makeEnriched({ id: 'h4', isTarget: true, coreLow: 900, coreHigh: 960 }, 1000), // excluded (near)
        ];
        const watch = [
            makeEnriched({ id: 'w1', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: false, probeLow: 950, probeHigh: 1050 }, 1000), // hit
            makeEnriched({ id: 'w2', sheetTarget: 'watch', shares: 0, avgPrice: 0, isTarget: true, coreLow: 800, coreHigh: 900 }, 1000), // excluded (far)
        ];

        assert.equal(countHeldTargetLineHits(held), 2);
        assert.equal(countWatchLineHits(watch), 1);
        assert.equal(calcFinanceNavBadgeCount(held, watch), 3);
        assert.equal(calcFinanceNavBadgeCount([], []), 0);
    });
});

describe('R3: 買い増し対象外の並び順・アラート例外・表示分割', () => {
    test('hasHeldSellOrReviewAlert は撤退到達と2階アラートのみ true にし、非2階 +20%/3年以上は除外する', () => {
        // 撤退到達は階層や isTarget を問わず true
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: true,
                strategyFloors: ['1F'],
                isPlus20FromAvg: false,
                isOver3Years: false,
            }),
            true
        );
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: true,
                strategyFloors: [],
                isPlus20FromAvg: false,
                isOver3Years: false,
            }),
            true
        );

        // 2F の +20% / 3年以上は true
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: false,
                strategyFloors: ['2F'],
                isPlus20FromAvg: true,
                isOver3Years: false,
            }),
            true
        );
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: false,
                strategyFloors: ['1F', '2F'],
                isPlus20FromAvg: false,
                isOver3Years: true,
            }),
            true
        );

        // 1F や 3F 単体での +20% / 3年以上はアラートにならない
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: false,
                strategyFloors: ['1F'],
                isPlus20FromAvg: true,
                isOver3Years: true,
            }),
            false
        );
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: false,
                strategyFloors: ['3F'],
                isPlus20FromAvg: true,
                isOver3Years: true,
            }),
            false
        );
        assert.equal(
            hasHeldSellOrReviewAlert({
                isBelowExitPrice: false,
                strategyFloors: [],
                isPlus20FromAvg: true,
                isOver3Years: true,
            }),
            false
        );
    });

    test('buildEnrichedStock 経由で撤退ライン・2F +20%・2F 3年以上が正しく優先度判定される', () => {
        const exitAlert = makeEnriched(
            { id: 'a0', isTarget: false, exitPrice: 1000, strategyFloors: ['1F'] },
            950
        );
        const plus20Alert = makeEnriched(
            { id: 'a1', isTarget: false, avgPrice: 1000, strategyFloors: ['2F'], purchaseDate: '2025-01-01' },
            1200
        );
        const over3YAlert = makeEnriched(
            { id: 'a2', isTarget: false, avgPrice: 1000, strategyFloors: ['2F'], purchaseDate: '2020-01-01' },
            1050
        );
        const non2FPlus20Over3Y = makeEnriched(
            {
                id: 'n7',
                isTarget: false,
                avgPrice: 1000,
                strategyFloors: ['1F', '3F'],
                purchaseDate: '2020-01-01',
                coreLow: 1100,
                coreHigh: 1300,
            },
            1250
        );

        assert.equal(exitAlert.isBelowExitPrice, true);
        assert.equal(getHeldActionPriority(exitAlert), 0);

        assert.equal(plus20Alert.isPlus20FromAvg, true);
        assert.equal(getHeldActionPriority(plus20Alert), 1);

        assert.equal(over3YAlert.isOver3Years, true);
        assert.equal(getHeldActionPriority(over3YAlert), 2);

        assert.equal(non2FPlus20Over3Y.isPlus20FromAvg, true);
        assert.equal(non2FPlus20Over3Y.isOver3Years, true);
        assert.equal(non2FPlus20Over3Y.lineStatus, 'core_in');
        assert.equal(getHeldActionPriority(non2FPlus20Over3Y), 7);
    });

    test('getHeldActionPriority は全優先度 0〜7 を仕様通り返す', () => {
        // 0: 撤退金額到達（isTarget === false でも最優先）
        const p0 = makeEnriched(
            { isTarget: false, exitPrice: 1100, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1000
        );
        assert.equal(getHeldActionPriority(p0), 0);

        // 1: 2階 +20%（isTarget === false でも優先、3年以上より先）
        const p1 = makeEnriched(
            { isTarget: false, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1200
        );
        assert.equal(getHeldActionPriority(p1), 1);

        // 2: 2階 3年以上（isTarget === false でも優先）
        const p2 = makeEnriched(
            { isTarget: false, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1100
        );
        assert.equal(getHeldActionPriority(p2), 2);

        // 3〜6: isTarget === true の買い増しライン優先度
        const p3 = makeEnriched({ isTarget: true, coreLow: 950, coreHigh: 1050 }, 1000);
        const p4 = makeEnriched({ isTarget: true, probeLow: 950, probeHigh: 1050 }, 1000);
        const p5CoreNear = makeEnriched({ isTarget: true, coreLow: 900, coreHigh: 970 }, 1000);
        const p5ProbeNear = makeEnriched({ isTarget: true, probeLow: 900, probeHigh: 970 }, 1000);
        const p6Far = makeEnriched({ isTarget: true, probeLow: 700, probeHigh: 800 }, 1000);
        const p6NoZone = makeEnriched({ isTarget: true }, 1000);
        const p6Unknown = makeEnriched({ isTarget: true, coreLow: 950, coreHigh: 1050 }, 1000, { isError: true });

        assert.equal(getHeldActionPriority(p3), 3);
        assert.equal(getHeldActionPriority(p4), 4);
        assert.equal(getHeldActionPriority(p5CoreNear), 5);
        assert.equal(getHeldActionPriority(p5ProbeNear), 5);
        assert.equal(getHeldActionPriority(p6Far), 6);
        assert.equal(getHeldActionPriority(p6NoZone), 6);
        assert.equal(getHeldActionPriority(p6Unknown), 6);

        // 7: isTarget === false（アラートなし）は lineStatus に関わらず一律 7
        const p7CoreIn = makeEnriched({ isTarget: false, coreLow: 950, coreHigh: 1050 }, 1000);
        const p7ProbeIn = makeEnriched({ isTarget: false, probeLow: 950, probeHigh: 1050 }, 1000);
        const p7CoreNear = makeEnriched({ isTarget: false, coreLow: 900, coreHigh: 970 }, 1000);
        const p7ProbeNear = makeEnriched({ isTarget: false, probeLow: 900, probeHigh: 970 }, 1000);
        const p7Far = makeEnriched({ isTarget: false, probeLow: 700, probeHigh: 800 }, 1000);

        assert.equal(p7CoreIn.lineStatus, 'core_in');
        assert.equal(p7ProbeIn.lineStatus, 'probe_in');
        assert.equal(p7CoreNear.lineStatus, 'core_near');
        assert.equal(p7ProbeNear.lineStatus, 'probe_near');
        assert.equal(getHeldActionPriority(p7CoreIn), 7);
        assert.equal(getHeldActionPriority(p7ProbeIn), 7);
        assert.equal(getHeldActionPriority(p7CoreNear), 7);
        assert.equal(getHeldActionPriority(p7ProbeNear), 7);
        assert.equal(getHeldActionPriority(p7Far), 7);
    });

    test('sortHeldStocks は入力配列を変更せず優先度順・同一優先度は銘柄コード昇順で並べる', () => {
        const s7CoreInB = makeEnriched({ id: 's7b', symbol: '9432', isTarget: false, coreLow: 950, coreHigh: 1050 }, 1000);
        const s7FarA = makeEnriched({ id: 's7a', symbol: '1301', isTarget: false, probeLow: 500, probeHigh: 600 }, 1000);
        const s6TargetFar = makeEnriched({ id: 's6', symbol: '8001', isTarget: true, probeLow: 700, probeHigh: 800 }, 1000);
        const s5TargetNear = makeEnriched({ id: 's5', symbol: '8031', isTarget: true, probeLow: 900, probeHigh: 970 }, 1000);
        const s4TargetProbeIn = makeEnriched({ id: 's4', symbol: '8058', isTarget: true, probeLow: 950, probeHigh: 1050 }, 1000);
        const s3TargetCoreIn = makeEnriched({ id: 's3', symbol: '8306', isTarget: true, coreLow: 950, coreHigh: 1050 }, 1000);
        const s2NonTarget2F3Y = makeEnriched(
            { id: 's2', symbol: '7203', isTarget: false, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1050
        );
        const s1NonTarget2FPlus20 = makeEnriched(
            { id: 's1', symbol: '6758', isTarget: false, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2025-01-01' },
            1250
        );
        const s0NonTargetExit = makeEnriched(
            { id: 's0', symbol: '9984', isTarget: false, exitPrice: 1100, strategyFloors: ['1F'] },
            1000
        );

        const input = [
            s7CoreInB,
            s6TargetFar,
            s2NonTarget2F3Y,
            s4TargetProbeIn,
            s7FarA,
            s0NonTargetExit,
            s5TargetNear,
            s1NonTarget2FPlus20,
            s3TargetCoreIn,
        ];
        const snapshotIds = input.map((x) => x.id);

        const sorted = sortHeldStocks(input);

        // 元の配列は変更されない
        assert.deepEqual(
            input.map((x) => x.id),
            snapshotIds
        );

        assert.deepEqual(
            sorted.map((x) => x.id),
            ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7a', 's7b']
        );
    });

    test('splitHeldStocksForDisplay はアラート付き対象外と対象銘柄を primaryHeld に、アラートなし対象外を nonTargetHeld に分ける', () => {
        const nonTargetExit = makeEnriched(
            { id: 'p_exit', symbol: '9984', isTarget: false, exitPrice: 1100 },
            1000
        );
        const nonTarget2FPlus20 = makeEnriched(
            { id: 'p_2f20', symbol: '6758', isTarget: false, strategyFloors: ['2F'], avgPrice: 1000 },
            1200
        );
        const nonTarget2F3Y = makeEnriched(
            { id: 'p_2f3y', symbol: '7203', isTarget: false, strategyFloors: ['2F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1000
        );
        const targetCoreIn = makeEnriched({ id: 'p_target_in', symbol: '8306', isTarget: true, coreLow: 950, coreHigh: 1050 }, 1000);
        const targetFar = makeEnriched({ id: 'p_target_far', symbol: '8316', isTarget: true, coreLow: 500, coreHigh: 600 }, 1000);

        // 買い増し対象外かつアラートなし（ライン内や1F +20%でも nonTargetHeld に入る）
        const nonTargetCoreIn = makeEnriched({ id: 'nt_core', symbol: '2914', isTarget: false, coreLow: 950, coreHigh: 1050 }, 1000);
        const nonTarget1FPlus20 = makeEnriched(
            { id: 'nt_1f20', symbol: '9432', isTarget: false, strategyFloors: ['1F'], avgPrice: 1000, purchaseDate: '2020-01-01' },
            1300
        );

        const sorted = sortHeldStocks([
            nonTargetCoreIn,
            targetFar,
            nonTarget2F3Y,
            nonTarget1FPlus20,
            targetCoreIn,
            nonTargetExit,
            nonTarget2FPlus20,
        ]);

        const { primaryHeld, nonTargetHeld } = splitHeldStocksForDisplay(sorted);

        assert.deepEqual(
            primaryHeld.map((x) => x.id),
            ['p_exit', 'p_2f20', 'p_2f3y', 'p_target_in', 'p_target_far']
        );
        assert.deepEqual(
            nonTargetHeld.map((x) => x.id),
            ['nt_core', 'nt_1f20']
        );

        // 空配列や片側のみのエッジケース
        assert.deepEqual(splitHeldStocksForDisplay([]), { primaryHeld: [], nonTargetHeld: [] });
    });
});

describe('R4: 国内株式・国外株式の判定と絞り込み', () => {
    test('isForeignStock は国内株を false、国外株（米国株/外国株/海外ETF）を true と判定する', () => {
        const domesticCases: Array<Pick<StockItem, 'isUS' | 'currency' | 'type'> & { symbol?: string }> = [
            { symbol: '8306', isUS: false, currency: 'JPY', type: '国内株式' },
            { symbol: '130A', isUS: false, currency: 'JPY', type: '国内株式' },
            { symbol: '7203.T', isUS: false, currency: 'JPY', type: '' },
        ];
        for (const item of domesticCases) {
            assert.equal(isForeignStock(item), false, `${item.symbol} should be domestic`);
        }

        const foreignCases: Array<Pick<StockItem, 'isUS' | 'currency' | 'type'> & { label: string }> = [
            { label: 'AAPL (isUS: true)', isUS: true, currency: 'USD', type: '米国株式' },
            { label: 'VYM (isUS: true)', isUS: true, currency: 'USD', type: '米国株式' },
            { label: 'BRK.B (isUS: true)', isUS: true, currency: 'USD', type: '米国株式' },
            { label: 'currency USD only', isUS: false, currency: 'USD', type: '' },
            { label: 'type 米国株式', isUS: false, currency: 'JPY', type: '米国株式' },
            { label: 'type 外国株式', isUS: false, currency: 'JPY', type: '外国株式' },
            { label: 'type 海外ETF', isUS: false, currency: 'JPY', type: '海外ETF' },
            { label: 'type 国外株式', isUS: false, currency: 'JPY', type: '国外株式' },
        ];
        for (const item of foreignCases) {
            assert.equal(isForeignStock(item), true, `${item.label} should be foreign`);
        }
    });

    test('buildEnrichedStock によるシンボル正規化後も国内株・国外株が正しく分類される', () => {
        const jp4Digit = makeEnriched({ symbol: '8306', isUS: false, currency: 'JPY', type: '国内株式' }, 1500);
        const jpAlpha = makeEnriched({ symbol: '130A', isUS: false, currency: 'JPY', type: '国内株式' }, 1200);
        const jpDotT = makeEnriched({ symbol: '7203.T', isUS: false, currency: 'JPY', type: '国内株式' }, 2500);

        const usAapl = makeEnriched({ symbol: 'AAPL', isUS: true, currency: 'USD', type: '米国株式' }, 220);
        const usVym = makeEnriched({ symbol: 'VYM', isUS: false, currency: 'JPY', type: '国内株式' }, 120); // symbolからUS判定
        const usBrkB = makeEnriched({ symbol: 'BRK.B', isUS: true, currency: 'USD', type: '米国株式' }, 450);

        assert.equal(isForeignStock(jp4Digit), false);
        assert.equal(isForeignStock(jpAlpha), false);
        assert.equal(isForeignStock(jpDotT), false);

        assert.equal(isForeignStock(usAapl), true);
        assert.equal(isForeignStock(usVym), true);
        assert.equal(isForeignStock(usBrkB), true);
    });

    test('matchesMarketFilter は all / jp / foreign で全銘柄を重複・漏れなく分割する', () => {
        const stocks = [
            makeEnriched({ id: 'jp1', symbol: '8306', isUS: false, currency: 'JPY', type: '国内株式' }, 1500),
            makeEnriched({ id: 'jp2', symbol: '130A', isUS: false, currency: 'JPY', type: '国内株式' }, 1200),
            makeEnriched({ id: 'jp3', symbol: '7203.T', isUS: false, currency: 'JPY', type: '国内株式' }, 2500),
            makeEnriched({ id: 'us1', symbol: 'AAPL', isUS: true, currency: 'USD', type: '米国株式' }, 220),
            makeEnriched({ id: 'us2', symbol: 'VYM', isUS: true, currency: 'USD', type: '米国株式' }, 120),
            makeEnriched({ id: 'us3', symbol: 'BRK.B', isUS: true, currency: 'USD', type: '米国株式' }, 450),
            makeStock({ id: 'fx1', symbol: 'CUSTOM', isUS: false, currency: 'JPY', type: '海外ETF' }),
        ];

        const allMatched = stocks.filter((s) => matchesMarketFilter(s, 'all' satisfies MarketFilter));
        const jpMatched = stocks.filter((s) => matchesMarketFilter(s, 'jp' satisfies MarketFilter));
        const foreignMatched = stocks.filter((s) => matchesMarketFilter(s, 'foreign' satisfies MarketFilter));

        assert.equal(allMatched.length, stocks.length);
        assert.deepEqual(
            jpMatched.map((s) => s.id),
            ['jp1', 'jp2', 'jp3']
        );
        assert.deepEqual(
            foreignMatched.map((s) => s.id),
            ['us1', 'us2', 'us3', 'fx1']
        );

        // 分割不変条件: jp件数 + foreign件数 === all件数、重複なし
        assert.equal(jpMatched.length + foreignMatched.length, allMatched.length);
        const unionIds = new Set([...jpMatched.map((s) => s.id), ...foreignMatched.map((s) => s.id)]);
        assert.equal(unionIds.size, allMatched.length);
    });
});

describe('セキュリティ強化（Phase 1: SEC-03/04/06/07）', () => {
    test('isValidGasWebAppUrl は正規のGASウェブアプリURLのみ許可する', () => {
        const valid = 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec';
        assert.equal(isValidGasWebAppUrl(valid), true);
        assert.equal(isValidGasWebAppUrl('http://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec'), false);
        assert.equal(isValidGasWebAppUrl('https://evil.example.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec'), false);
        assert.equal(isValidGasWebAppUrl('https://script.google.com/macros/s/short/exec'), false);
        assert.equal(isValidGasWebAppUrl('https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/dev'), false);
        assert.equal(isValidGasWebAppUrl('https://user:pass@script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec'), false);
    });

    test('parseOptionalNumber / parseOptionalPrice / buildEnrichedStock は極端な値やInfinityを安全に防ぐ', () => {
        assert.equal(parseOptionalNumber(Number.POSITIVE_INFINITY), null);
        assert.equal(parseOptionalNumber(Number.NaN), null);
        assert.equal(parseOptionalNumber(Number.MAX_SAFE_INTEGER + 1000), null);
        assert.equal(parseOptionalPrice(MAX_STOCK_PRICE), MAX_STOCK_PRICE);
        assert.equal(parseOptionalPrice(MAX_STOCK_PRICE + 1), null);
        assert.equal(parseOptionalPrice(-100), null);

        const extreme = makeEnriched({ shares: 1e20, avgPrice: 1e20, dividend: 1e20 }, 1e20, { currentPrice: 1e20 }, 150);
        assert.equal(Number.isFinite(extreme.valuationJpy), true);
        assert.equal(Number.isFinite(extreme.costJpy), true);
        assert.equal(Number.isFinite(extreme.profitJpy), true);
        assert.equal(Number.isFinite(extreme.annualDividendJpy), true);
    });

    test('sanitizeForFirestore は危険なキー・非有限数値・深すぎる階層を除去する', () => {
        const malicious = JSON.parse(
            '{"safe":123,"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"__secret__":"x"}'
        ) as Record<string, unknown>;
        const cleaned = sanitizeForFirestore(malicious) as Record<string, unknown>;
        assert.equal(cleaned.safe, 123);
        assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'prototype'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__secret__'), false);
        assert.equal(({} as Record<string, unknown>).polluted, undefined);

        const nums = sanitizeForFirestore({ a: Number.NaN, b: Number.POSITIVE_INFINITY, c: -Infinity, d: 42 });
        assert.deepEqual(nums, { a: 0, b: 0, c: 0, d: 42 });

        let deep: Record<string, unknown> = { leaf: 'ok' };
        for (let i = 0; i < 30; i++) {
            deep = { child: deep };
        }
        const sanitizedDeep = sanitizeForFirestore(deep);
        let cur: unknown = sanitizedDeep;
        let depth = 0;
        while (cur && typeof cur === 'object' && 'child' in (cur as Record<string, unknown>)) {
            cur = (cur as Record<string, unknown>).child;
            depth += 1;
        }
        assert.equal(cur, null);
        assert.equal(depth <= 21, true);
    });

    test('calculateNisaReservedAmount は異常な金額でNaNや上限超過を返さない', () => {
        const target = new Date(2026, 11, 25);
        const next = new Date(2027, 0, 25);
        const now = new Date(2026, 11, 26);
        assert.equal(
            calculateNisaReservedAmount({ enabled: true, amount: Number.NaN, day: 10, lastProcessedMonth: '' }, target, next, now),
            0
        );
        assert.equal(
            calculateNisaReservedAmount({ enabled: true, amount: Number.POSITIVE_INFINITY, day: 10, lastProcessedMonth: '' }, target, next, now),
            0
        );
        assert.equal(
            calculateNisaReservedAmount({ enabled: true, amount: MAX_MONEY_JPY + 5000, day: 10, lastProcessedMonth: '' }, target, next, now),
            MAX_MONEY_JPY
        );
    });
});

describe('セキュリティ強化（Phase 2: SEC-09/12/14）', () => {
    test('isAllowedGasRedirectUrl は Google Apps Script の安全なHTTPS転送先のみ許可する', () => {
        assert.equal(
            isAllowedGasRedirectUrl('https://script.googleusercontent.com/macros/echo?user_content_key=abc'),
            true
        );
        assert.equal(isAllowedGasRedirectUrl('https://script.google.com/macros/s/abc/exec'), true);
        assert.equal(isAllowedGasRedirectUrl('http://script.googleusercontent.com/macros/echo'), false);
        assert.equal(isAllowedGasRedirectUrl('https://evil.example.com/steal'), false);
        assert.equal(isAllowedGasRedirectUrl('http://169.254.169.254/latest/meta-data'), false);
        assert.equal(isAllowedGasRedirectUrl('https://user:pass@script.googleusercontent.com/macros/echo'), false);
    });

    test('escapeCsvCell は先頭空白付きの数式も無害化し、formatCsvDate は不正日付を空文字にする', () => {
        assert.equal(escapeCsvCell('=1+1'), '"\'=1+1"');
        assert.equal(escapeCsvCell(' =1+1'), '"\' =1+1"');
        assert.equal(escapeCsvCell('\t+cmd'), '"\'\t+cmd"');
        assert.equal(escapeCsvCell('  @SUM(A1)'), '"\'  @SUM(A1)"');
        assert.equal(escapeCsvCell('食費 "ランチ"'), '"食費 ""ランチ"""');

        assert.equal(formatCsvDate('not-a-date'), '');
        assert.equal(formatCsvDate('2026-12-30T00:00:00.000Z').includes('Invalid'), false);
        assert.equal(formatCsvDate('2026-12-30T00:00:00.000Z').length > 0, true);
    });

    test('splitMemoUrls は日本語括弧や句読点・未対応の閉じ括弧をURLから除外して元文を保持する', () => {
        const s1 = '参考（https://example.com/ir）。';
        const p1 = splitMemoUrls(s1);
        assert.deepEqual(p1, [
            { type: 'text', value: '参考（' },
            { type: 'url', value: 'https://example.com/ir' },
            { type: 'text', value: '）。' },
        ]);
        assert.equal(p1.map((x) => x.value).join(''), s1);

        const s2 = '(https://example.com/a_(b)), 「https://example.com/c」';
        const p2 = splitMemoUrls(s2);
        assert.deepEqual(p2, [
            { type: 'text', value: '(' },
            { type: 'url', value: 'https://example.com/a_(b)' },
            { type: 'text', value: '), 「' },
            { type: 'url', value: 'https://example.com/c' },
            { type: 'text', value: '」' },
        ]);
        assert.equal(p2.map((x) => x.value).join(''), s2);
    });
});
