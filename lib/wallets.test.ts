import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

import {
    applyReserveMove,
    categoryHint,
    categoryLabel,
    describeInputDate,
    describeRecordDay,
    formatShortYen,
    formatYen,
    isIncoming,
    placeOfCategory,
    previewReserveMove,
    recordActionLabel,
    reserveMonths,
    toDateInputValue,
    walletCategories,
    walletForSelection,
    walletLevel,
    type RecordRouting,
    type ReserveMove,
} from './wallets';

const routing: RecordRouting = {
    appMode: 'simple',
    dividendSettings: { mode: 'invest100', investRatio: 50, otherTarget: 'target' },
    surplusAction: 'invest',
    hasPool: true,
};

describe('カテゴリと財布の対応', () => {
    test('各財布に出すカテゴリは、共通の臨時収入を除いてその財布に属する', () => {
        for (const wallet of ['life', 'free', 'invest'] as const) {
            for (const isTactics of [true, false]) {
                for (const category of walletCategories(wallet, { isTactics, hasPool: true })) {
                    if (category === '臨時収入') continue;
                    assert.equal(placeOfCategory(category), wallet, category);
                }
            }
        }
    });

    test('備えの出し入れは、どの財布のカテゴリにも出さない', () => {
        const all = (['life', 'free', 'invest'] as const).flatMap((w) =>
            walletCategories(w, { isTactics: false, hasPool: true })
        );
        assert.ok(!all.includes('生活防衛へ') && !all.includes('生活防衛利用'));
        assert.equal(placeOfCategory('生活防衛へ'), 'reserve');
    });

    test('取り置きがないときは「取り置きを使う」を出さない', () => {
        assert.deepEqual(walletCategories('free', { isTactics: false, hasPool: false }), ['特別支出', '臨時収入']);
    });

    test('知らないカテゴリは生活費として扱い、名前はそのまま出す', () => {
        assert.equal(placeOfCategory('昔のカテゴリ'), 'life');
        assert.equal(categoryLabel('昔のカテゴリ'), '昔のカテゴリ');
        assert.equal(categoryHint('昔のカテゴリ'), undefined);
    });

    test('臨時収入は特別費と投資で同じカテゴリを使い、同じ動きになる', () => {
        for (const isTactics of [true, false]) {
            assert.ok(walletCategories('free', { isTactics, hasPool: true }).includes('臨時収入'));
            assert.ok(walletCategories('invest', { isTactics, hasPool: true }).includes('臨時収入'));
        }
    });

    test('臨時収入を選んでも、選んだ財布から別の財布へ移らない', () => {
        const options = { isTactics: false, hasPool: true };
        const select = (wallet: 'life' | 'free' | 'invest', category: string) =>
            walletForSelection(wallet, walletCategories(wallet, options), category);
        assert.equal(select('free', '臨時収入'), 'free');
        assert.equal(select('invest', '臨時収入'), 'invest');
        assert.equal(select('invest', '食費'), 'life');
        assert.equal(select('free', '生活防衛へ'), 'life');
    });

    test('同じカテゴリでも、株と投資信託を呼び分ける', () => {
        assert.equal(categoryLabel('投資'), '投信を買う');
        assert.equal(categoryLabel('投資', true), '株を買う');
        assert.equal(categoryLabel('投資回収'), '投信を売る');
        assert.equal(categoryLabel('投資回収', true), '株を売る');
        assert.equal(categoryLabel('配当金', true), '配当金');
    });
});

describe('記録ボタンの文言', () => {
    test('配当金は配分の設定に合わせて変わる', () => {
        const split = (otherTarget: 'target' | 'defense') =>
            recordActionLabel('配当金', {
                ...routing,
                dividendSettings: { mode: 'split', investRatio: 50, otherTarget },
            });
        assert.equal(recordActionLabel('配当金', routing), '待機に入れる');
        assert.equal(split('defense'), '待機と備えに分けて入れる');
        assert.equal(split('target'), '待機と取り置きに分けて入れる');
    });

    test('臨時収入は、按分の条件がそろったときだけ分ける', () => {
        const target: RecordRouting = { ...routing, appMode: 'technical', surplusAction: 'target' };
        assert.equal(recordActionLabel('臨時収入', target), '待機と取り置きに分けて入れる');
        assert.equal(recordActionLabel('臨時収入', { ...target, hasPool: false }), '待機に入れる');
        assert.equal(recordActionLabel('臨時収入', { ...target, appMode: 'simple' }), '待機に入れる');
    });
});

describe('金額・日付の表示', () => {
    test('短い金額は切り捨てて、実際より多く見せない', () => {
        assert.equal(formatShortYen(99_999), '99,999');
        assert.equal(formatShortYen(100_000), '10.0万');
        assert.equal(formatShortYen(799_999), '79.9万');
        assert.equal(formatShortYen(1_295_000), '129万');
        assert.equal(formatShortYen(12_345_678), '1234万');
        assert.equal(formatShortYen(123_456_789), '1.2億');
        assert.equal(formatShortYen(-1200), '−1,200');
        assert.equal(formatYen(-1200), '−¥1,200');
    });

    test('残量は0〜100に収まる', () => {
        assert.equal(walletLevel(-10, 100), 0);
        assert.equal(walletLevel(50, 100), 50);
        assert.equal(walletLevel(500, 100), 100);
        assert.equal(walletLevel(500, 0), 100);
    });

    test('備えの月数', () => {
        assert.equal(reserveMonths(186_000, 42_000), 4.4);
        assert.equal(reserveMonths(186_000, 0), null);
    });

    test('日付の呼び方', () => {
        const today = new Date(2027, 0, 1, 0, 30);
        assert.equal(toDateInputValue(today), '2027-01-01');
        assert.equal(describeInputDate('2027-01-01', today), '今日 1/1');
        assert.equal(describeInputDate('2026-12-31', today), '昨日 12/31');
        assert.equal(describeInputDate('2026-12-25', today), '2026/12/25 金');
        assert.equal(describeInputDate('', today), '日付を選ぶ');
    });

    test('残高調整の「その他」は入金なら＋になる', () => {
        assert.equal(isIncoming({ category: 'その他', type: 'income' }), true);
        assert.equal(isIncoming({ category: 'その他', type: 'expense' }), false);
        assert.equal(isIncoming({ category: '配当金' }), true);
    });
});

describe('備えの出し入れ', () => {
    const now = { reserve: 186_000, investCash: 94_500, monthlyExpense: 42_000 };
    const move = (over: Partial<ReserveMove>): ReserveMove => ({
        mode: 'deposit',
        amount: 50_000,
        memo: '',
        source: 'outside',
        ...over,
    });

    test('待機から移したときだけ、待機が同じ額だけ減る', () => {
        assert.deepEqual(applyReserveMove(move({}), { reserve: 100, investCash: 200 }), { reserve: 50_100, investCash: 200 });
        const after = applyReserveMove(move({ source: 'investCash' }), now);
        assert.equal(after.reserve, 236_000);
        assert.equal(after.investCash, 44_500);
    });

    test('取り崩しは備えだけを減らす', () => {
        const after = applyReserveMove(move({ mode: 'withdraw', source: 'investCash' }), now);
        assert.equal(after.reserve, 136_000);
        assert.equal(after.investCash, 94_500);
    });

    test('残高を超えると実行できない', () => {
        assert.equal(previewReserveMove(move({ mode: 'withdraw', amount: 186_001 }), now).canSubmit, false);
        assert.equal(previewReserveMove(move({ mode: 'withdraw', amount: 186_000 }), now).canSubmit, true);
        assert.equal(previewReserveMove(move({ source: 'investCash', amount: 94_501 }), now).canSubmit, false);
        assert.equal(previewReserveMove(move({ amount: 94_501 }), now).canSubmit, true);
        assert.equal(previewReserveMove(move({ amount: 0 }), now).canSubmit, false);
    });

    test('実行後の状態を先に伝える', () => {
        assert.equal(previewReserveMove(move({ mode: 'withdraw' }), now).message, '残りは¥136,000、3.2か月分になります');
        assert.equal(
            previewReserveMove(move({ source: 'investCash' }), now).message,
            '備えは¥236,000、5.6か月分。待機は¥44,500に減ります'
        );
    });

    test('上限10億円超や非有限数値を安全に防ぐ', () => {
        assert.equal(previewReserveMove(move({ amount: 1_000_000_001 }), now).canSubmit, false);
        assert.equal(previewReserveMove(move({ amount: Number.POSITIVE_INFINITY }), now).canSubmit, false);
        assert.deepEqual(applyReserveMove(move({ amount: Number.NaN }), { reserve: 100, investCash: 200 }), {
            reserve: 100,
            investCash: 200,
        });
    });

    test('SEC-17: applyReserveMove 単体でも残高超過を防ぎ、describeRecordDay は不正日付で — を返す', () => {
        assert.deepEqual(applyReserveMove(move({ mode: 'withdraw', amount: 150 }), { reserve: 100, investCash: 200 }), {
            reserve: 100,
            investCash: 200,
        });
        assert.deepEqual(
            applyReserveMove(move({ mode: 'deposit', source: 'investCash', amount: 250 }), {
                reserve: 100,
                investCash: 200,
            }),
            { reserve: 100, investCash: 200 }
        );
        assert.equal(describeRecordDay('invalid-date'), '—');
    });
});
