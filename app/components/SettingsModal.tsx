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
    secretCode: string;
    setSecretCode: (val: string) => void;
    downloadCSV: () => void;
    handleUpdateSettings: () => void;
    setIsSettingMode: (val: boolean) => void;
    setTacticsGuideType: (val: 'uncontrol' | 'control' | 'defense' | 'all' | null) => void;
    userName: string;
    onOpenHelp: () => void;
    onLogout: () => void;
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
        setIsUnlimitedArchive,
        secretCode,
        setSecretCode,
        downloadCSV,
        handleUpdateSettings,
        setIsSettingMode,
        setTacticsGuideType,
        userName,
        onOpenHelp,
        onLogout,
    } = props;

    const [movedNotice, setMovedNotice] = useState<string>('');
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
            `プール金 ¥${amt.toLocaleString()} を生活防衛資金へ移動準備しました（下の「設定を保存して戻る」を押すと確定します）。`
        );
    };

    return (
        <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden animation-fade-in max-w-md mx-auto">
            <div className="bg-blue-600 p-4 flex items-center justify-between">
                <span className="w-8" />
                <h2 className="text-white font-bold text-sm tracking-widest uppercase">Settings</h2>
                <button
                    type="button"
                    onClick={() => setIsSettingMode(false)}
                    className="text-white/80 hover:text-white text-xs font-bold px-2 py-1"
                >
                    ✕
                </button>
            </div>
            <div className="p-6 space-y-8 max-h-[75vh] overflow-y-auto">
                <section>
                    <h3 className="text-xs font-bold text-gray-500 uppercase mb-3 border-b border-gray-100 dark:border-gray-700 pb-1">
                        アプリモード設定
                    </h3>
                    <div className="flex gap-2 mb-2">
                        <button
                            type="button"
                            onClick={() => {
                                setAppMode('simple');
                                setIsTacticsMode(false);
                            }}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
                                appMode === 'simple'
                                    ? 'bg-blue-600 text-white shadow-md'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-700'
                            }`}
                        >
                            シンプルモード
                        </button>
                        <button
                            type="button"
                            onClick={() => setAppMode('technical')}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
                                appMode === 'technical'
                                    ? 'bg-indigo-600 text-white shadow-md'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-700'
                            }`}
                        >
                            テクニカルモード
                        </button>
                    </div>
                    <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        {appMode === 'simple'
                            ? '「3つの財布」の基本機能のみを使用するシンプルなモードです。'
                            : 'Tactics Mode、臨時収入・配当金の配分、自動積立などの高度な機能が利用できます。'}
                    </p>
                </section>

                {appMode === 'technical' && (
                    <>
                        <section>
                            <h3 className="text-xs font-bold text-gray-500 uppercase mb-3 border-b border-gray-100 dark:border-gray-700 pb-1">
                                モード設定
                            </h3>
                            <div className="flex items-center justify-between bg-indigo-50 dark:bg-indigo-900/20 p-3 rounded-xl mb-2">
                                <div>
                                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-300 block">
                                        Tactics Mode
                                    </span>
                                    <span className="text-[9px] text-gray-400 block">
                                        資金の性質（義務・裁量）で管理
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={isTacticsMode}
                                        onChange={(e) => setIsTacticsMode(e.target.checked)}
                                        className="toggle"
                                    />
                                </div>
                            </div>
                            {isTacticsMode && (
                                <button
                                    type="button"
                                    onClick={() => setTacticsGuideType('all')}
                                    className="w-full text-center text-[10px] text-blue-500 underline py-1"
                                >
                                    【定義を確認】義務・裁量の分類例
                                </button>
                            )}
                        </section>

                        <section>
                            <h3 className="text-xs font-bold text-pink-500 uppercase mb-3 border-b border-pink-100 dark:border-pink-900 pb-1">
                                余剰金の扱い（生活費・特別費の余り）
                            </h3>
                            <div className="bg-pink-50 dark:bg-pink-900/20 p-3 rounded-xl mb-2">
                                <p className="text-[10px] text-gray-500 dark:text-gray-300 mb-2">
                                    給料日に前月の生活費・特別費が余っていた場合の行き先:
                                </p>
                                <div className="grid grid-cols-3 gap-1.5 mb-3">
                                    <button
                                        type="button"
                                        onClick={() => setSurplusAction('defense')}
                                        className={`py-2 px-1 rounded-lg text-[11px] font-bold transition ${
                                            normalizedSurplus === 'defense'
                                                ? 'bg-emerald-600 text-white shadow'
                                                : 'bg-white dark:bg-gray-700 text-gray-500'
                                        }`}
                                    >
                                        🏰 生活防衛資金
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSurplusAction('invest')}
                                        className={`py-2 px-1 rounded-lg text-[11px] font-bold transition ${
                                            normalizedSurplus === 'invest'
                                                ? 'bg-indigo-600 text-white shadow'
                                                : 'bg-white dark:bg-gray-700 text-gray-500'
                                        }`}
                                    >
                                        📈 投資待機資金
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSurplusAction('target')}
                                        className={`py-2 px-1 rounded-lg text-[11px] font-bold transition ${
                                            normalizedSurplus === 'target'
                                                ? 'bg-pink-500 text-white shadow'
                                                : 'bg-white dark:bg-gray-700 text-gray-500'
                                        }`}
                                    >
                                        🎁 プール金
                                    </button>
                                </div>

                                <div className="bg-white dark:bg-gray-700 p-2.5 rounded-lg space-y-2">
                                    <div>
                                        <label className="text-[10px] text-gray-400 block">
                                            プール金 / 欲しい物 (名称)
                                        </label>
                                        <input
                                            type="text"
                                            maxLength={50}
                                            className="w-full p-1 border-b border-gray-200 dark:border-gray-600 bg-transparent text-xs"
                                            value={targetItem?.name || ''}
                                            onChange={(e) =>
                                                setTargetItem({
                                                    name: e.target.value.slice(0, 50),
                                                    targetAmount: targetItem?.targetAmount || 0,
                                                    currentAmount: targetItem?.currentAmount || 0,
                                                })
                                            }
                                            placeholder="例: プール金枠 / 新しい家電"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] text-gray-400 block">
                                            目標金額 (上限目安)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            max={1000000000}
                                            className="w-full p-1 border-b border-gray-200 dark:border-gray-600 bg-transparent text-xs"
                                            value={targetItem?.targetAmount || ''}
                                            onChange={(e) =>
                                                setTargetItem({
                                                    name: targetItem?.name || '',
                                                    targetAmount: Math.max(
                                                        0,
                                                        Math.min(1000000000, Math.floor(Number(e.target.value) || 0))
                                                    ),
                                                    currentAmount: targetItem?.currentAmount || 0,
                                                })
                                            }
                                            placeholder="100000"
                                        />
                                    </div>
                                    <p className="text-[9px] text-gray-400 mt-1">
                                        ※欲しい物や不定期な出費用の貯金箱として使えます（残高がある場合はトップ画面に表示されます）。
                                    </p>
                                </div>
                            </div>
                        </section>

                        <section>
                            <h3 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase mb-3 border-b border-emerald-100 dark:border-emerald-900 pb-1">
                                配当金の配分ルール（株管理と連動）
                            </h3>
                            <div className="bg-emerald-50 dark:bg-emerald-900/20 p-3 rounded-xl space-y-3">
                                <p className="text-[10px] text-gray-500 dark:text-gray-300 leading-relaxed">
                                    株管理画面や財布画面で「配当金」を記録したときの自動振り分けルールです。
                                </p>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setDividendSettings({
                                                ...dividendSettings,
                                                mode: 'invest100',
                                            })
                                        }
                                        className={`flex-1 py-2 px-2 rounded-lg text-[11px] font-bold transition ${
                                            dividendSettings.mode === 'invest100'
                                                ? 'bg-emerald-600 text-white shadow'
                                                : 'bg-white dark:bg-gray-700 text-gray-500'
                                        }`}
                                    >
                                        100% 投資待機資金へ
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setDividendSettings({
                                                ...dividendSettings,
                                                mode: 'split',
                                            })
                                        }
                                        className={`flex-1 py-2 px-2 rounded-lg text-[11px] font-bold transition ${
                                            dividendSettings.mode === 'split'
                                                ? 'bg-emerald-600 text-white shadow'
                                                : 'bg-white dark:bg-gray-700 text-gray-500'
                                        }`}
                                    >
                                        一部を別枠へ分ける
                                    </button>
                                </div>

                                {dividendSettings.mode === 'split' && (
                                    <div className="bg-white dark:bg-gray-700 p-2.5 rounded-lg space-y-2.5">
                                        <div className="flex items-center gap-3">
                                            <div className="flex flex-col items-center min-w-[48px]">
                                                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                                                    投資待機
                                                </span>
                                                <span className="text-sm font-bold font-mono text-indigo-600 dark:text-indigo-300">
                                                    {dividendSettings.investRatio}%
                                                </span>
                                            </div>
                                            <input
                                                type="range"
                                                min="0"
                                                max="100"
                                                step="10"
                                                value={dividendSettings.investRatio}
                                                onChange={(e) =>
                                                    setDividendSettings({
                                                        ...dividendSettings,
                                                        investRatio: Math.max(
                                                            0,
                                                            Math.min(100, Number(e.target.value) || 0)
                                                        ),
                                                    })
                                                }
                                                className="flex-1 accent-emerald-500"
                                            />
                                            <div className="flex flex-col items-center min-w-[48px]">
                                                <span className="text-[10px] font-bold text-pink-600 dark:text-pink-300">
                                                    {dividendSettings.otherTarget === 'defense'
                                                        ? '生活防衛'
                                                        : 'プール金'}
                                                </span>
                                                <span className="text-sm font-bold font-mono text-pink-600 dark:text-pink-300">
                                                    {100 - dividendSettings.investRatio}%
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-[10px] text-gray-500 dark:text-gray-300">
                                            <span>残りの行き先:</span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setDividendSettings({
                                                        ...dividendSettings,
                                                        otherTarget: 'target',
                                                    })
                                                }
                                                className={`px-2 py-1 rounded font-bold ${
                                                    dividendSettings.otherTarget === 'target'
                                                        ? 'bg-pink-500 text-white'
                                                        : 'bg-gray-100 dark:bg-gray-600'
                                                }`}
                                            >
                                                🎁 プール金
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setDividendSettings({
                                                        ...dividendSettings,
                                                        otherTarget: 'defense',
                                                    })
                                                }
                                                className={`px-2 py-1 rounded font-bold ${
                                                    dividendSettings.otherTarget === 'defense'
                                                        ? 'bg-emerald-600 text-white'
                                                        : 'bg-gray-100 dark:bg-gray-600'
                                                }`}
                                            >
                                                🏰 生活防衛資金
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>

                        <section>
                            <h3 className="text-xs font-bold text-amber-500 uppercase mb-3 border-b border-amber-100 dark:border-amber-900 pb-1">
                                臨時収入の按分コントロール
                            </h3>
                            <div className="bg-amber-50 dark:bg-amber-900/20 p-3 rounded-xl mb-2">
                                <p className="text-[10px] text-gray-500 dark:text-gray-300 mb-2 leading-relaxed">
                                    臨時収入があった際、「投資待機資金」と「プール金(Target枠)」へ自動で振り分けます。
                                    <br />
                                    <span className="font-bold text-amber-600 dark:text-amber-400">
                                        推奨設定: 投資 50% / プール金 50%
                                    </span>
                                </p>
                                <div className="flex items-center gap-3">
                                    <div className="flex flex-col items-center">
                                        <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                            投資待機
                                        </span>
                                        <span className="text-sm font-bold font-mono text-indigo-600 dark:text-indigo-400">
                                            {tempIncomeInvestRatio}%
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        step="10"
                                        value={tempIncomeInvestRatio}
                                        onChange={(e) =>
                                            setTempIncomeInvestRatio(
                                                Math.max(0, Math.min(100, Number(e.target.value) || 0))
                                            )
                                        }
                                        className="flex-1 accent-amber-500"
                                    />
                                    <div className="flex flex-col items-center">
                                        <span className="text-[10px] font-bold text-pink-600 dark:text-pink-400">
                                            プール
                                        </span>
                                        <span className="text-sm font-bold font-mono text-pink-600 dark:text-pink-400">
                                            {100 - tempIncomeInvestRatio}%
                                        </span>
                                    </div>
                                </div>
                                {normalizedSurplus !== 'target' && (
                                    <p className="text-[10px] text-amber-600 dark:text-amber-300 mt-2 font-bold">
                                        ※「余剰金の扱い」が「プール金」以外のときは、臨時収入は全額「投資待機資金」に入ります。
                                    </p>
                                )}
                            </div>
                        </section>
                    </>
                )}

                <section>
                    <h3 className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase mb-3 border-b border-blue-100 dark:border-blue-900 pb-1">
                        基本予算設定（毎月の給料日補充）
                    </h3>
                    <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-xl mb-4">
                        <label className="text-[10px] text-blue-500 font-bold block mb-1">
                            1ヶ月の総収入から自動振り分け (5:2:3)
                        </label>
                        <div className="flex gap-2">
                            <input
                                type="number"
                                min={0}
                                max={1000000000}
                                placeholder="例: 300000"
                                className="flex-1 p-2 bg-white dark:bg-gray-700 rounded text-sm"
                                value={totalMonthlyIncome || ''}
                                onChange={(e) =>
                                    setTotalMonthlyIncome(
                                        Math.max(0, Math.min(1000000000, Math.floor(Number(e.target.value) || 0)))
                                    )
                                }
                            />
                            <button
                                type="button"
                                onClick={calculateBudgetDistribution}
                                className="bg-blue-600 text-white text-xs font-bold px-3 rounded shadow-sm"
                            >
                                反映
                            </button>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="col-span-2 flex items-center justify-between bg-gray-50 dark:bg-gray-700 p-2 rounded-lg">
                            <span className="text-[10px] font-bold text-gray-500 dark:text-gray-300">
                                生活費予算モード
                            </span>
                            <div className="flex gap-1">
                                <button
                                    type="button"
                                    onClick={() => setLivingBudgetMode('daily')}
                                    className={`px-2 py-1 text-[10px] rounded ${
                                        livingBudgetMode === 'daily'
                                            ? 'bg-blue-600 text-white'
                                            : 'text-gray-400'
                                    }`}
                                >
                                    日割(積上)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLivingBudgetMode('monthly')}
                                    className={`px-2 py-1 text-[10px] rounded ${
                                        livingBudgetMode === 'monthly'
                                            ? 'bg-blue-600 text-white'
                                            : 'text-gray-400'
                                    }`}
                                >
                                    月額(減算)
                                </button>
                            </div>
                        </div>
                        {livingBudgetMode === 'daily' ? (
                            <div>
                                <label className="text-[10px] text-gray-400 block mb-1">1日の生活費予算</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={100000000}
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                                    value={dailyBudget || ''}
                                    onChange={(e) =>
                                        setDailyBudget(
                                            Math.max(0, Math.min(100000000, Math.floor(Number(e.target.value) || 0)))
                                        )
                                    }
                                />
                            </div>
                        ) : (
                            <div>
                                <label className="text-[10px] text-gray-400 block mb-1">1ヶ月の生活費予算</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={1000000000}
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                                    value={monthlyLivingBudget || ''}
                                    onChange={(e) =>
                                        setMonthlyLivingBudget(
                                            Math.max(0, Math.min(1000000000, Math.floor(Number(e.target.value) || 0)))
                                        )
                                    }
                                />
                            </div>
                        )}
                        <div>
                            <label className="text-[10px] text-gray-400 block mb-1">給料日</label>
                            <input
                                type="number"
                                min={1}
                                max={31}
                                className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                                value={payday || ''}
                                onChange={(e) =>
                                    setPayday(Math.max(1, Math.min(31, Math.floor(Number(e.target.value) || 1))))
                                }
                            />
                        </div>
                        <div>
                            <label className="text-[10px] text-gray-400 block mb-1">特別費積立(月)</label>
                            <input
                                type="number"
                                min={0}
                                max={1000000000}
                                className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm"
                                value={monthlySavingTarget || ''}
                                onChange={(e) =>
                                    setMonthlySavingTarget(
                                        Math.max(0, Math.min(1000000000, Math.floor(Number(e.target.value) || 0)))
                                    )
                                }
                            />
                        </div>
                        <div>
                            <label className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold block mb-1">
                                生活防衛資金積立(月)
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={1000000000}
                                className="w-full p-2 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm"
                                value={monthlyDefenseTarget || ''}
                                onChange={(e) =>
                                    setMonthlyDefenseTarget(
                                        Math.max(0, Math.min(1000000000, Math.floor(Number(e.target.value) || 0)))
                                    )
                                }
                            />
                        </div>
                        <div className="col-span-2">
                            <label className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold block mb-1">
                                投資待機資金積立(月) ※NISA積立＋個別株予算
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={1000000000}
                                className="w-full p-2 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800 rounded-lg text-sm"
                                value={monthlyInvestmentTarget || ''}
                                onChange={(e) =>
                                    setMonthlyInvestmentTarget(
                                        Math.max(0, Math.min(1000000000, Math.floor(Number(e.target.value) || 0)))
                                    )
                                }
                            />
                        </div>
                    </div>
                </section>

                <section>
                    <h3 className="text-xs font-bold text-red-500 uppercase mb-3 border-b border-red-100 dark:border-red-900 pb-1">
                        残高修正 (リセット)
                    </h3>

                    {targetItem && targetItem.currentAmount > 0 && (
                        <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 space-y-2">
                            <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold">
                                💡 移行サポート：これまでのプール金を「生活防衛資金」へ移す
                            </p>
                            <button
                                type="button"
                                onClick={handleMovePoolToDefense}
                                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow transition"
                            >
                                今のプール金（¥{targetItem.currentAmount.toLocaleString()}）を生活防衛資金へ移す
                            </button>
                        </div>
                    )}
                    {movedNotice && (
                        <p className="mb-3 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 p-2 rounded-lg">
                            {movedNotice}
                        </p>
                    )}

                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-600 dark:text-gray-300">
                                {isTacticsMode && appMode === 'technical'
                                    ? 'アンコントロール(生活費) 残高'
                                    : '生活費 残高'}
                            </label>
                            <input
                                type="number"
                                className="w-32 p-2 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.living}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        living: Math.floor(Number(e.target.value) || 0),
                                    })
                                }
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-600 dark:text-gray-300">
                                {isTacticsMode && appMode === 'technical'
                                    ? 'コントロール(特別費) 残高'
                                    : '特別費 残高'}
                            </label>
                            <input
                                type="number"
                                className="w-32 p-2 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.special}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        special: Math.floor(Number(e.target.value) || 0),
                                    })
                                }
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                🏰 生活防衛資金 残高
                            </label>
                            <input
                                type="number"
                                className="w-32 p-2 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.defenseFund}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        defenseFund: Math.floor(Number(e.target.value) || 0),
                                    })
                                }
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                👛 投資待機資金 残高
                            </label>
                            <input
                                type="number"
                                className="w-32 p-2 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.investCash}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        investCash: Math.floor(Number(e.target.value) || 0),
                                    })
                                }
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-600 dark:text-gray-300">
                                🌱 投資信託 (累計積立元本)
                            </label>
                            <input
                                type="number"
                                className="w-32 p-2 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.nisaTrustCost}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        nisaTrustCost: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                    })
                                }
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <div>
                                <label className="text-xs font-bold text-gray-600 dark:text-gray-300 block">
                                    🌱 投資信託 (現在評価額)
                                </label>
                                <span className="text-[9px] text-gray-400">空欄なら元本と同額として表示</span>
                            </div>
                            <input
                                type="number"
                                placeholder="元本と同額"
                                className="w-32 p-2 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900 rounded-lg text-right font-mono text-sm"
                                value={tempResetValues.nisaTrustValueInput}
                                onChange={(e) =>
                                    setTempResetValues({
                                        ...tempResetValues,
                                        nisaTrustValueInput: e.target.value,
                                    })
                                }
                            />
                        </div>
                    </div>
                </section>

                {appMode === 'technical' && (
                    <section>
                        <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase mb-3 border-b border-indigo-100 dark:border-indigo-900 pb-1">
                            自動積立・固定費
                        </h3>
                        <div className="bg-indigo-50 dark:bg-indigo-900/30 p-3 rounded-xl mb-4">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                    NISA自動積立（投資信託）
                                </span>
                                <input
                                    type="checkbox"
                                    checked={nisaSettings.enabled}
                                    onChange={(e) =>
                                        setNisaSettings({ ...nisaSettings, enabled: e.target.checked })
                                    }
                                    className="toggle"
                                />
                            </div>
                            {nisaSettings.enabled && (
                                <div className="space-y-2">
                                    <div className="flex gap-2">
                                        <input
                                            type="number"
                                            min={0}
                                            max={100000000}
                                            placeholder="金額"
                                            className="flex-1 p-2 rounded text-xs"
                                            value={nisaSettings.amount || ''}
                                            onChange={(e) =>
                                                setNisaSettings({
                                                    ...nisaSettings,
                                                    amount: Math.max(
                                                        0,
                                                        Math.min(100000000, Math.floor(Number(e.target.value) || 0))
                                                    ),
                                                })
                                            }
                                        />
                                        <input
                                            type="number"
                                            min={1}
                                            max={31}
                                            placeholder="日"
                                            className="w-16 p-2 rounded text-xs"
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
                                    </div>
                                    <p className="text-[9px] text-indigo-600/80 dark:text-indigo-300/80">
                                        ※ 積立実行日まで、この金額は「投資待機資金」から自動で取り置き（予約）されます。
                                    </p>
                                </div>
                            )}
                        </div>
                        <div className="mb-2">
                            <div className="flex justify-between items-center mb-2">
                                <label className="text-[10px] text-gray-400 font-bold uppercase">
                                    サブスクリプション
                                </label>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const rawName = prompt('名称 (50文字以内)');
                                        if (!rawName || !rawName.trim()) return;
                                        const n = rawName.trim().slice(0, 50);
                                        const a = prompt('金額 (1以上の整数)');
                                        const parsedAmount = Number(a);
                                        if (!a || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 100000000) {
                                            alert('金額には1以上の有効な数値を入力してください');
                                            return;
                                        }
                                        const d = prompt('支払日 (1〜31、空欄で毎月1日以降)');
                                        let parsedDay: number | '' = '';
                                        if (d && d.trim() !== '') {
                                            const numDay = Number(d);
                                            if (!Number.isFinite(numDay) || numDay < 1 || numDay > 31) {
                                                alert('支払日には1〜31の数値を入力してください');
                                                return;
                                            }
                                            parsedDay = Math.floor(numDay);
                                        }
                                        const allowedCats = [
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
                                        const c = prompt(`カテゴリ (${allowedCats.join(' / ')})`, 'その他');
                                        const validCat = c && allowedCats.includes(c.trim()) ? c.trim() : 'その他';
                                        setSubscriptions([
                                            ...subscriptions,
                                            {
                                                id: Date.now(),
                                                name: n,
                                                amount: Math.floor(parsedAmount),
                                                payDay: parsedDay,
                                                category: validCat,
                                                lastPaidMonth: '',
                                            },
                                        ]);
                                    }}
                                    className="text-[10px] bg-indigo-100 text-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-300 px-2 py-1 rounded font-bold"
                                >
                                    追加
                                </button>
                            </div>
                            <div className="space-y-1">
                                {subscriptions.map((s) => (
                                    <div
                                        key={s.id}
                                        className="flex justify-between text-xs p-2 bg-gray-50 dark:bg-gray-700 rounded"
                                    >
                                        <span>
                                            {s.name} (¥{s.amount})
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSubscriptions(subscriptions.filter((i) => i.id !== s.id))
                                            }
                                            className="text-red-400"
                                        >
                                            削除
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </section>
                )}

                <section>
                    <h3 className="text-xs font-bold text-gray-500 uppercase mb-3 border-b border-gray-100 dark:border-gray-700 pb-1">
                        表示設定
                    </h3>
                    <div className="flex gap-2 mb-4">
                        {(['light', 'dark', 'system'] as ThemeOption[]).map((t) => (
                            <button
                                type="button"
                                key={t}
                                onClick={() => setTheme(t)}
                                className={`flex-1 py-2 text-xs font-bold rounded-lg border ${
                                    theme === t
                                        ? 'bg-gray-800 text-white dark:bg-white dark:text-gray-900 border-transparent'
                                        : 'border-gray-200 dark:border-gray-600 text-gray-500'
                                }`}
                            >
                                {t === 'light' ? 'ライト' : t === 'dark' ? 'ダーク' : '自動'}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">CSV出力機能</span>
                        <input
                            type="checkbox"
                            checked={isCsvMode}
                            onChange={(e) => setIsCsvMode(e.target.checked)}
                        />
                    </div>
                    {isCsvMode && (
                        <button
                            type="button"
                            onClick={downloadCSV}
                            className="mt-2 text-xs text-green-600 underline block mb-4"
                        >
                            過去データのダウンロード
                        </button>
                    )}

                    {appMode === 'technical' && (
                        <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-[10px] text-gray-400 font-bold uppercase">
                                    高度な設定 (保存期間)
                                </span>
                                {isUnlimitedArchive ? (
                                    <span className="text-[10px] bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400 px-2 py-0.5 rounded font-bold">
                                        無制限モード有効
                                    </span>
                                ) : (
                                    <span className="text-[10px] bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400 px-2 py-0.5 rounded font-bold">
                                        直近6ヶ月
                                    </span>
                                )}
                            </div>
                            {!isUnlimitedArchive && (
                                <div className="flex gap-2">
                                    <input
                                        type="password"
                                        placeholder="認証コード(4桁)"
                                        maxLength={4}
                                        className="flex-1 p-2 bg-gray-50 dark:bg-gray-700 rounded text-xs text-center tracking-widest font-mono"
                                        value={secretCode}
                                        onChange={(e) => setSecretCode(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const res = await fetch('/api/verify-code', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({ code: secretCode }),
                                                });
                                                const data = await res.json();
                                                if (res.ok && data.ok) {
                                                    setIsUnlimitedArchive(true);
                                                    setSecretCode('');
                                                    alert('無制限モードが解放されました。\n設定を保存してください。');
                                                } else {
                                                    alert(data.message || 'コードが違います');
                                                    setSecretCode('');
                                                }
                                            } catch {
                                                alert('認証の確認に失敗しました');
                                            }
                                        }}
                                        className="bg-gray-800 dark:bg-gray-600 text-white text-xs px-3 rounded shadow-sm hover:bg-gray-700"
                                    >
                                        適用
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </section>

                <section>
                    <h3 className="text-xs font-bold text-gray-500 mb-3 border-b border-gray-100 dark:border-gray-700 pb-1">
                        使い方とアカウント
                    </h3>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onOpenHelp}
                            className="h-11 flex-1 rounded-full bg-field text-sm font-bold text-foreground"
                        >
                            使い方を見る
                        </button>
                        <button
                            type="button"
                            onClick={onLogout}
                            className="h-11 flex-1 rounded-full bg-field text-sm font-bold text-foreground"
                        >
                            ログアウト
                        </button>
                    </div>
                    {userName && <p className="mt-2 text-[13px] text-sub">{userName}さんでログイン中</p>}
                </section>

                <button
                    type="button"
                    onClick={handleUpdateSettings}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white p-4 rounded-xl font-bold text-sm shadow-lg transition-transform active:scale-95"
                >
                    設定を保存して戻る
                </button>
            </div>
        </div>
    );
};
