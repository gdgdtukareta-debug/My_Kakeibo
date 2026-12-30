import React, { useState } from 'react';
import {
    AppMode,
    BudgetMode,
    DividendSettings,
    NisaSettings,
    Subscription,
    SurplusAction,
    TargetItem,
    ThemeOption,
} from '../types';
import { categoryLabel } from '@/lib/wallets';
import { getAuthJsonHeaders } from '@/lib/clientAuth';
import { BUTTON_MAIN, BUTTON_SUB, Field, INPUT, Segmented, SplitSlider, Switch, TEXT_BUTTON } from './ui';

export type ResetValuesState = {
    living: number;
    special: number;
    defenseFund: number;
    investCash: number;
    nisaTrustCost: number;
    nisaTrustValueInput: string;
};

type SettingsModalProps = {
    appMode: AppMode;
    setAppMode: (mode: AppMode) => void;
    isTacticsMode: boolean;
    setIsTacticsMode: (val: boolean) => void;
    surplusAction: SurplusAction;
    setSurplusAction: (val: SurplusAction) => void;
    targetItem: TargetItem | null;
    setTargetItem: (item: TargetItem | null) => void;
    tempIncomeInvestRatio: number;
    setTempIncomeInvestRatio: (val: number) => void;
    dividendSettings: DividendSettings;
    setDividendSettings: (val: DividendSettings) => void;
    totalMonthlyIncome: number;
    setTotalMonthlyIncome: (val: number) => void;
    calculateBudgetDistribution: () => void;
    livingBudgetMode: BudgetMode;
    setLivingBudgetMode: (mode: BudgetMode) => void;
    dailyBudget: number;
    setDailyBudget: (val: number) => void;
    monthlyLivingBudget: number;
    setMonthlyLivingBudget: (val: number) => void;
    payday: number;
    setPayday: (val: number) => void;
    monthlySavingTarget: number;
    setMonthlySavingTarget: (val: number) => void;
    monthlyDefenseTarget: number;
    setMonthlyDefenseTarget: (val: number) => void;
    monthlyInvestmentTarget: number;
    setMonthlyInvestmentTarget: (val: number) => void;
    tempResetValues: ResetValuesState;
    setTempResetValues: (val: ResetValuesState) => void;
    nisaSettings: NisaSettings;
    setNisaSettings: (val: NisaSettings) => void;
    subscriptions: Subscription[];
    setSubscriptions: (val: Subscription[]) => void;
    theme: ThemeOption;
    setTheme: (val: ThemeOption) => void;
    isCsvMode: boolean;
    setIsCsvMode: (val: boolean) => void;
    isUnlimitedArchive: boolean;
    setIsUnlimitedArchive: (val: boolean) => void;
    onUnlockUnlimited: (unlockProof: string) => Promise<void>;
    secretCode: string;
    setSecretCode: (val: string) => void;
    downloadCSV: () => void;
    handleUpdateSettings: () => void;
    isSubmitting?: boolean;
    setIsSettingMode: (val: boolean) => void;
    setTacticsGuideType: (val: 'uncontrol' | 'control' | 'defense' | 'all' | null) => void;
    userName: string;
    onOpenHelp: () => void;
    onLogout: () => void;
};

const MAX_AMOUNT = 1000000000;
const MAX_SUBSCRIPTIONS = 50;

const clampInt = (raw: string, min: number, max = MAX_AMOUNT) =>
    Math.max(min, Math.min(max, Math.floor(Number(raw) || 0)));

const SUBSCRIPTION_CATEGORIES = [
    '食費',
    '日用品',
    '趣味',
    '仕事',
    'その他',
    '特別支出',
    'アンコントロール',
    'コントロール',
    '貯金',
];

const toWhole = (raw: string, max = MAX_AMOUNT) => Math.max(0, Math.min(max, Math.floor(Number(raw) || 0)));

const AmountField = ({
    label,
    value,
    onChange,
    max = MAX_AMOUNT,
    placeholder,
    note,
}: {
    label: string;
    value: number;
    onChange: (next: number) => void;
    max?: number;
    placeholder?: string;
    note?: string;
}) => (
    <Field label={label} note={note}>
        <input
            type="number"
            inputMode="numeric"
            min={0}
            max={max}
            placeholder={placeholder}
            className={`${INPUT} font-bold`}
            value={value || ''}
            onChange={(e) => onChange(toWhole(e.target.value, max))}
        />
    </Field>
);

const Section = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => (
    <section className="border-t border-line pt-6">
        <h3 className="text-base font-bold">{title}</h3>
        {note && <p className="mt-1 text-[13px] text-sub">{note}</p>}
        <div className="mt-3 space-y-4">{children}</div>
    </section>
);

/** 残高を直す行。財布の色の印をつけて、どのお金かを見分けやすくする */
const BalanceRow = ({
    mark,
    label,
    value,
    placeholder,
    min = -MAX_AMOUNT,
    max = MAX_AMOUNT,
    onChange,
}: {
    mark: string;
    label: string;
    value: number | string;
    placeholder?: string;
    min?: number;
    max?: number;
    onChange: (raw: string) => void;
}) => (
    <label className="flex items-center gap-2.5 text-[15px]">
        <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded ${mark}`} />
        <span className="min-w-0 flex-1">{label}</span>
        <input
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            placeholder={placeholder}
            className="h-12 w-36 shrink-0 rounded-xl bg-field px-3 text-right text-base font-bold"
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    </label>
);

const SubscriptionForm = ({
    currentCount,
    onAdd,
}: {
    currentCount: number;
    onAdd: (subscription: Subscription) => void;
}) => {
    const [name, setName] = useState('');
    const [amount, setAmount] = useState('');
    const [payDay, setPayDay] = useState('');
    const [category, setCategory] = useState('その他');
    const [error, setError] = useState('');

    const add = () => {
        if (currentCount >= MAX_SUBSCRIPTIONS) {
            return setError(`固定費は最大${MAX_SUBSCRIPTIONS}件まで登録できます`);
        }
        const parsedAmount = Number(amount);
        const parsedDay = Number(payDay);
        if (!name.trim()) return setError('名前を入れてください');
        if (!Number.isFinite(parsedAmount) || parsedAmount < 1 || parsedAmount > 100000000) {
            return setError('金額は1円〜1億円で入れてください');
        }
        if (payDay.trim() !== '' && (!Number.isFinite(parsedDay) || parsedDay < 1 || parsedDay > 31)) {
            return setError('支払日は1〜31で入れてください');
        }
        onAdd({
            id: Date.now(),
            name: name.trim().slice(0, 50),
            amount: Math.floor(parsedAmount),
            payDay: payDay.trim() === '' ? '' : Math.floor(parsedDay),
            category,
            lastPaidMonth: '',
        });
        setName('');
        setAmount('');
        setPayDay('');
        setError('');
    };

    return (
        <div className="space-y-3 rounded-[20px] border border-line p-4">
            <Field label="名前">
                <input
                    type="text"
                    maxLength={50}
                    className={INPUT}
                    placeholder="例：音楽アプリ"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
            </Field>
            <div className="grid grid-cols-2 gap-3">
                <Field label="金額">
                    <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100000000}
                        step={1}
                        className={INPUT}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                    />
                </Field>
                <Field label="支払日">
                    <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={31}
                        className={INPUT}
                        placeholder="1"
                        value={payDay}
                        onChange={(e) => setPayDay(e.target.value)}
                    />
                </Field>
            </div>
            <Field label="カテゴリ">
                <select className={INPUT} value={category} onChange={(e) => setCategory(e.target.value)}>
                    {SUBSCRIPTION_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                            {categoryLabel(c)}
                        </option>
                    ))}
                </select>
            </Field>
            {error && (
                <p role="alert" className="text-sm text-alert">
                    {error}
                </p>
            )}
            <button type="button" onClick={add} className={`${BUTTON_SUB} w-full`}>
                固定費を追加
            </button>
        </div>
    );
};

export const SettingsModal: React.FC<SettingsModalProps> = (props) => {
    const {
        appMode,
        setAppMode,
        isTacticsMode,
        setIsTacticsMode,
        surplusAction,
        setSurplusAction,
        targetItem,
        setTargetItem,
        tempIncomeInvestRatio,
        setTempIncomeInvestRatio,
        dividendSettings,
        setDividendSettings,
        totalMonthlyIncome,
        setTotalMonthlyIncome,
        calculateBudgetDistribution,
        livingBudgetMode,
        setLivingBudgetMode,
        dailyBudget,
        setDailyBudget,
        monthlyLivingBudget,
        setMonthlyLivingBudget,
        payday,
        setPayday,
        monthlySavingTarget,
        setMonthlySavingTarget,
        monthlyDefenseTarget,
        setMonthlyDefenseTarget,
        monthlyInvestmentTarget,
        setMonthlyInvestmentTarget,
        tempResetValues,
        setTempResetValues,
        nisaSettings,
        setNisaSettings,
        subscriptions,
        setSubscriptions,
        theme,
        setTheme,
        isCsvMode,
        setIsCsvMode,
        isUnlimitedArchive,
        onUnlockUnlimited,
        secretCode,
        setSecretCode,
        downloadCSV,
        handleUpdateSettings,
        isSubmitting = false,
        setIsSettingMode,
        setTacticsGuideType,
        userName,
        onOpenHelp,
        onLogout,
    } = props;

    const [movedNotice, setMovedNotice] = useState<string>('');
    const [isVerifyingCode, setIsVerifyingCode] = useState(false);
    const normalizedSurplus: 'defense' | 'invest' | 'target' =
        surplusAction === 'save' ? 'invest' : surplusAction;

    const handleMovePoolToDefense = () => {
        if (!targetItem || targetItem.currentAmount <= 0) return;
        const amt = targetItem.currentAmount;
        setTempResetValues({
            ...tempResetValues,
            defenseFund: tempResetValues.defenseFund + amt,
        });
        setTargetItem({
            ...targetItem,
            currentAmount: 0,
        });
        setMovedNotice(
            `取り置きの ¥${amt.toLocaleString()} を備えへ移す準備をしました。下の「保存する」を押すと決まります。`
        );
    };

    const handleVerifyCode = async () => {
        if (isVerifyingCode || !secretCode.trim()) return;
        setIsVerifyingCode(true);
        try {
            const headers = await getAuthJsonHeaders();
            const res = await fetch('/api/verify-code', {
                method: 'POST',
                headers,
                body: JSON.stringify({ code: secretCode }),
            });
            const data = await res.json();
            if (res.ok && data.ok && typeof data.unlockProof === 'string') {
                await onUnlockUnlimited(data.unlockProof);
                setSecretCode('');
                alert('保存期間が無制限になりました。');
            } else {
                alert(data.message || 'コードが違います');
                setSecretCode('');
            }
        } catch {
            alert('認証の確認に失敗しました');
        } finally {
            setIsVerifyingCode(false);
        }
    };

    const isTechnical = appMode === 'technical';
    const isTactics = isTacticsMode && isTechnical;
    const setReset = (patch: Partial<ResetValuesState>) => setTempResetValues({ ...tempResetValues, ...patch });
    const setPool = (patch: Partial<TargetItem>) =>
        setTargetItem({
            name: targetItem?.name || '',
            targetAmount: targetItem?.targetAmount || 0,
            currentAmount: targetItem?.currentAmount || 0,
            ...patch,
        });

    return (
        <div className="mx-auto max-w-xl">
            <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">設定</h2>
                <button
                    type="button"
                    onClick={() => setIsSettingMode(false)}
                    className="-mr-2 h-11 px-2 text-sm text-sub"
                >
                    保存せずに閉じる
                </button>
            </div>

            <div className="mt-3 space-y-8">
                <section className="space-y-3">
                    <Segmented
                        label="アプリモード"
                        options={[
                            { id: 'simple', label: 'シンプル' },
                            { id: 'technical', label: 'テクニカル' },
                        ]}
                        value={appMode}
                        onChange={(mode) => {
                            setAppMode(mode);
                            if (mode === 'simple') setIsTacticsMode(false);
                        }}
                    />
                    <p className="text-[13px] text-sub">
                        {isTechnical
                            ? '取り置き、臨時収入や配当金の分け方、自動の積立と固定費も使えます。'
                            : '3つの財布の基本だけを使います。'}
                    </p>
                    {isTechnical && (
                        <div>
                            <Switch
                                label="Tactics Mode"
                                note="出費を「義務」と「裁量」に分けて管理します"
                                checked={isTacticsMode}
                                onChange={setIsTacticsMode}
                            />
                            {isTacticsMode && (
                                <button type="button" onClick={() => setTacticsGuideType('all')} className={TEXT_BUTTON}>
                                    義務と裁量の分け方を見る
                                </button>
                            )}
                        </div>
                    )}
                </section>

                <Section title="毎月の予算" note="給料日に、この金額をそれぞれの財布へ入れます">
                    <div className="rounded-[20px] border border-line p-4">
                        <AmountField
                            label="手取りから5割・2割・3割に分ける"
                            placeholder="例：300000"
                            value={totalMonthlyIncome}
                            onChange={setTotalMonthlyIncome}
                        />
                        <button
                            type="button"
                            onClick={calculateBudgetDistribution}
                            className={`${BUTTON_SUB} mt-3 w-full`}
                        >
                            下の予算に反映
                        </button>
                    </div>

                    <div className="space-y-3 rounded-[20px] bg-life-soft p-4 [&_input]:bg-background">
                        <h4 className="font-bold">生活費</h4>
                        <Segmented
                            label="生活費の予算の立て方"
                            options={[
                                { id: 'daily', label: '1日ごとに増える' },
                                { id: 'monthly', label: '1か月分まとめて' },
                            ]}
                            value={livingBudgetMode}
                            onChange={setLivingBudgetMode}
                        />
                        {livingBudgetMode === 'daily' ? (
                            <AmountField
                                label="1日の予算"
                                max={100000000}
                                value={dailyBudget}
                                onChange={setDailyBudget}
                            />
                        ) : (
                            <AmountField
                                label="1か月の予算"
                                value={monthlyLivingBudget}
                                onChange={setMonthlyLivingBudget}
                            />
                        )}
                    </div>
                    <div className="rounded-[20px] bg-free-soft p-4 [&_input]:bg-background">
                        <h4 className="mb-2 font-bold">特別費</h4>
                        <AmountField
                            label="1か月の予算"
                            value={monthlySavingTarget}
                            onChange={setMonthlySavingTarget}
                        />
                    </div>
                    <div className="rounded-[20px] bg-invest-soft p-4 [&_input]:bg-background">
                        <h4 className="mb-2 font-bold">投資</h4>
                        <AmountField
                            label="1か月に待機へ入れる額"
                            note="NISAの積立と、株を買うお金になります"
                            value={monthlyInvestmentTarget}
                            onChange={setMonthlyInvestmentTarget}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <AmountField
                            label="備えに入れる額（月）"
                            value={monthlyDefenseTarget}
                            onChange={setMonthlyDefenseTarget}
                        />
                        <Field label="給料日">
                            <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={31}
                                className={`${INPUT} font-bold`}
                                value={payday || ''}
                                onChange={(e) =>
                                    setPayday(Math.max(1, Math.min(31, Math.floor(Number(e.target.value) || 1))))
                                }
                            />
                        </Field>
                    </div>
                </Section>

                {isTechnical && (
                    <>
                        <Section title="余ったお金の行き先" note="給料日に、生活費と特別費の残りを移す先です">
                            <Segmented
                                label="余ったお金の行き先"
                                options={[
                                    { id: 'invest', label: '投資の待機' },
                                    { id: 'target', label: '取り置き' },
                                    { id: 'defense', label: '備え' },
                                ]}
                                value={normalizedSurplus}
                                onChange={setSurplusAction}
                            />
                        </Section>

                        <Section title="取り置き" note="旅行や家電など、目的のあるお金を特別費の中で分けておけます">
                            <Field label="取り置きの名前">
                                <input
                                    type="text"
                                    maxLength={50}
                                    className={INPUT}
                                    placeholder="例：春の旅行"
                                    value={targetItem?.name || ''}
                                    onChange={(e) => setPool({ name: e.target.value.slice(0, 50) })}
                                />
                            </Field>
                            <AmountField
                                label="目標の金額"
                                placeholder="100000"
                                value={targetItem?.targetAmount || 0}
                                onChange={(targetAmount) => setPool({ targetAmount })}
                            />
                        </Section>

                        <Section title="配当金の分け方" note="配当金を記録したときの行き先です">
                            <Segmented
                                label="配当金の分け方"
                                options={[
                                    { id: 'invest100', label: 'すべて待機へ' },
                                    { id: 'split', label: '一部を分ける' },
                                ]}
                                value={dividendSettings.mode}
                                onChange={(mode) => setDividendSettings({ ...dividendSettings, mode })}
                            />
                            {dividendSettings.mode === 'split' && (
                                <>
                                    <Segmented
                                        label="残りの行き先"
                                        options={[
                                            { id: 'target', label: '残りは取り置き' },
                                            { id: 'defense', label: '残りは備え' },
                                        ]}
                                        value={dividendSettings.otherTarget}
                                        onChange={(otherTarget) =>
                                            setDividendSettings({ ...dividendSettings, otherTarget })
                                        }
                                    />
                                    <SplitSlider
                                        label="配当金を待機に入れる割合"
                                        left="待機"
                                        right={dividendSettings.otherTarget === 'defense' ? '備え' : '取り置き'}
                                        value={dividendSettings.investRatio}
                                        onChange={(investRatio) =>
                                            setDividendSettings({ ...dividendSettings, investRatio })
                                        }
                                    />
                                </>
                            )}
                        </Section>

                        <Section title="臨時収入の分け方">
                            {normalizedSurplus === 'target' ? (
                                <SplitSlider
                                    label="臨時収入を待機に入れる割合"
                                    left="待機"
                                    right="取り置き"
                                    value={tempIncomeInvestRatio}
                                    onChange={setTempIncomeInvestRatio}
                                />
                            ) : (
                                <p className="text-sm">
                                    すべて待機に入ります。分けるには「余ったお金の行き先」を取り置きにしてください。
                                </p>
                            )}
                        </Section>

                        <Section title="自動の積立と固定費">
                            <div>
                                <Switch
                                    label="NISAの自動積立"
                                    note="毎月、待機から投資信託へ移します"
                                    checked={nisaSettings.enabled}
                                    onChange={(enabled) => setNisaSettings({ ...nisaSettings, enabled })}
                                />
                                {nisaSettings.enabled && (
                                    <>
                                        <div className="mt-2 grid grid-cols-2 gap-3">
                                            <AmountField
                                                label="毎月の金額"
                                                max={100000000}
                                                value={nisaSettings.amount}
                                                onChange={(amount) => setNisaSettings({ ...nisaSettings, amount })}
                                            />
                                            <Field label="積み立てる日">
                                                <input
                                                    type="number"
                                                    inputMode="numeric"
                                                    min={1}
                                                    max={31}
                                                    className={`${INPUT} font-bold`}
                                                    value={nisaSettings.day || ''}
                                                    onChange={(e) =>
                                                        setNisaSettings({
                                                            ...nisaSettings,
                                                            day: Math.max(
                                                                1,
                                                                Math.min(31, Math.floor(Number(e.target.value) || 1))
                                                            ),
                                                        })
                                                    }
                                                />
                                            </Field>
                                        </div>
                                        <p className="mt-2 text-[13px] text-sub">
                                            積み立てる日までは、この金額を「株に使える額」から除いて表示します。
                                        </p>
                                    </>
                                )}
                            </div>
                            <div>
                                <h4 className="text-[15px] font-bold">毎月の固定費</h4>
                                {subscriptions.length === 0 && (
                                    <p className="mt-1 text-[13px] text-sub">
                                        サブスクなどを登録すると、毎月自動で記録します。
                                    </p>
                                )}
                                <ul className="mb-3 divide-y divide-line">
                                    {subscriptions.map((s) => (
                                        <li key={s.id} className="flex min-h-12 items-center gap-3 text-[15px]">
                                            <span className="min-w-0 flex-1 break-words">{s.name}</span>
                                            <b>{s.amount.toLocaleString('ja-JP')}円</b>
                                            <button
                                                type="button"
                                                aria-label={`${s.name}を削除`}
                                                onClick={() =>
                                                    setSubscriptions(subscriptions.filter((i) => i.id !== s.id))
                                                }
                                                className="-mr-2 h-11 px-2 text-sm text-alert"
                                            >
                                                削除
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                <SubscriptionForm
                                    currentCount={subscriptions.length}
                                    onAdd={(added) => setSubscriptions([...subscriptions, added])}
                                />
                            </div>
                        </Section>
                    </>
                )}

                <Section title="いまの残高を直す" note="実際の残高とずれたときだけ使います">
                    <BalanceRow
                        mark="bg-life-strong"
                        label={isTactics ? 'アンコントロール' : '生活費'}
                        value={tempResetValues.living}
                        onChange={(raw) => setReset({ living: clampInt(raw, -MAX_AMOUNT, MAX_AMOUNT) })}
                    />
                    <BalanceRow
                        mark="bg-free-strong"
                        label={isTactics ? 'コントロール' : '特別費'}
                        value={tempResetValues.special}
                        onChange={(raw) => setReset({ special: clampInt(raw, -MAX_AMOUNT, MAX_AMOUNT) })}
                    />
                    <BalanceRow
                        mark="bg-invest-strong"
                        label="投資の待機"
                        value={tempResetValues.investCash}
                        onChange={(raw) => setReset({ investCash: clampInt(raw, -MAX_AMOUNT, MAX_AMOUNT) })}
                    />
                    <BalanceRow
                        mark="bg-invest-strong"
                        label="投資信託の元本"
                        min={0}
                        value={tempResetValues.nisaTrustCost}
                        onChange={(raw) => setReset({ nisaTrustCost: clampInt(raw, 0, MAX_AMOUNT) })}
                    />
                    <BalanceRow
                        mark="bg-invest-strong"
                        label="投資信託の評価額"
                        min={0}
                        placeholder="元本と同じ"
                        value={tempResetValues.nisaTrustValueInput}
                        onChange={(nisaTrustValueInput) => {
                            if (nisaTrustValueInput.trim() === '') {
                                setReset({ nisaTrustValueInput: '' });
                                return;
                            }
                            const n = Number(nisaTrustValueInput);
                            if (Number.isFinite(n)) {
                                setReset({ nisaTrustValueInput: String(Math.max(0, Math.min(MAX_AMOUNT, Math.floor(n)))) });
                            }
                        }}
                    />
                    <BalanceRow
                        mark="bg-reserve dark:bg-reserve-fill"
                        label="備え"
                        min={0}
                        value={tempResetValues.defenseFund}
                        onChange={(raw) => setReset({ defenseFund: clampInt(raw, 0, MAX_AMOUNT) })}
                    />
                    {targetItem && targetItem.currentAmount > 0 && (
                        <button type="button" onClick={handleMovePoolToDefense} className={`${BUTTON_SUB} w-full`}>
                            取り置きの {targetItem.currentAmount.toLocaleString('ja-JP')}円を備えへ移す
                        </button>
                    )}
                    {movedNotice && (
                        <p role="status" className="text-sm">
                            {movedNotice}
                        </p>
                    )}
                </Section>

                <Section title="表示とデータ">
                    <Segmented
                        label="画面の明るさ"
                        options={[
                            { id: 'light', label: 'ライト' },
                            { id: 'dark', label: 'ダーク' },
                            { id: 'system', label: '自動' },
                        ]}
                        value={theme}
                        onChange={setTheme}
                    />
                    <div>
                        <Switch
                            label="CSVで書き出す"
                            note="表計算ソフトで開ける形で、記録を保存できます"
                            checked={isCsvMode}
                            onChange={setIsCsvMode}
                        />
                        {isCsvMode && (
                            <button type="button" onClick={downloadCSV} className={TEXT_BUTTON}>
                                過去の記録をダウンロード
                            </button>
                        )}
                    </div>
                    {isTechnical && (
                        <div>
                            <div className="flex min-h-12 items-center justify-between text-[15px]">
                                <span>記録を残す期間</span>
                                <b>{isUnlimitedArchive ? '無制限' : '直近6か月'}</b>
                            </div>
                            {!isUnlimitedArchive && (
                                <div className="flex gap-2.5">
                                    <input
                                        type="password"
                                        aria-label="無制限にするための認証コード"
                                        placeholder="認証コード"
                                        maxLength={64}
                                        className={INPUT}
                                        value={secretCode}
                                        onChange={(e) => setSecretCode(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        disabled={isVerifyingCode || !secretCode.trim()}
                                        onClick={handleVerifyCode}
                                        className={`${BUTTON_SUB} shrink-0 disabled:opacity-50`}
                                    >
                                        {isVerifyingCode ? '確認中' : '無制限にする'}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </Section>

                <Section title="使い方とアカウント">
                    {userName && <p className="text-sm text-sub">{userName}さんでログイン中</p>}
                    <div className="grid grid-cols-2 gap-2.5">
                        <button type="button" onClick={onOpenHelp} className={BUTTON_SUB}>
                            使い方を見る
                        </button>
                        <button type="button" onClick={onLogout} className={BUTTON_SUB}>
                            ログアウト
                        </button>
                    </div>
                </Section>
            </div>

            <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-background px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
                <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleUpdateSettings}
                    className={`${BUTTON_MAIN} mx-auto block w-full max-w-xl disabled:opacity-50`}
                >
                    {isSubmitting ? '保存しています' : '保存する'}
                </button>
            </div>
        </div>
    );
};
