"use client";
import React, { useState, useEffect, useMemo, useSyncExternalStore } from 'react';
import { db, auth } from '../lib/firebase';
import { doc, getDoc, updateDoc, setDoc } from 'firebase/firestore';
import { signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged, User } from 'firebase/auth';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Pie } from 'react-chartjs-2';
import { SettingsModal, ResetValuesState } from './components/SettingsModal';
import { EditTransactionModal } from './components/EditTransactionModal';
import { FinanceView } from './components/finance/FinanceView';
import { SyncMergeMode } from './components/finance/GasSyncPanel';
import { getSystemDark, readStoredTheme, storeTheme, subscribeSystemDark } from '@/lib/theme';
import {
    AppMode,
    Archives,
    BudgetMode,
    DividendSettings,
    GasSyncConfig,
    MarketQuote,
    MonthlyBalanceRecord,
    NisaSettings,
    PortfolioData,
    StockItem,
    StockSheetTarget,
    StrategyFloor,
    Subscription,
    SurplusAction,
    TargetItem,
    ThemeOption,
    Transaction,
} from './types';
import {
    DEFAULT_USDJPY_FALLBACK,
    buildEnrichedStock,
    calcFinanceNavBadgeCount,
    calculateNisaReservedAmount,
    canonicalSymbolKey,
    generateStockId,
    mergeStrategyFloors,
    normalizePurchaseDate,
    normalizeSymbolInput,
    parseStrategyFloors,
    sanitizeForFirestore,
} from '../lib/financeUtils';

ChartJS.register(ArcElement, Tooltip, Legend);

// --- 休日・祝日判定と給料日計算ロジック ---
let fetchedHolidays: string[] = [];

const fallbackHolidays = [
    '2024-01-01', '2024-01-08', '2024-02-12', '2024-02-23', '2024-03-20', '2024-04-29', '2024-05-03', '2024-05-04', '2024-05-06', '2024-07-15', '2024-08-12', '2024-09-16', '2024-09-22', '2024-09-23', '2024-10-14', '2024-11-03', '2024-11-04', '2024-11-23',
    '2025-01-01', '2025-01-13', '2025-02-11', '2025-02-23', '2025-02-24', '2025-03-20', '2025-04-29', '2025-05-03', '2025-05-04', '2025-05-05', '2025-05-06', '2025-07-21', '2025-08-11', '2025-09-15', '2025-09-23', '2025-10-13', '2025-11-03', '2025-11-23', '2025-11-24',
    '2026-01-01', '2026-01-12', '2026-02-11', '2026-02-23', '2026-03-20', '2026-04-29', '2026-05-03', '2026-05-04', '2026-05-05', '2026-05-06', '2026-07-20', '2026-08-11', '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12', '2026-11-03', '2026-11-23',
];

if (typeof window !== 'undefined') {
    fetch('https://holidays-jp.github.io/api/v1/date.json')
        .then((res) => {
            if (!res.ok) throw new Error('Holiday API response not ok');
            return res.json();
        })
        .then((data) => {
            if (data && typeof data === 'object' && !Array.isArray(data)) {
                fetchedHolidays = Object.keys(data).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
            }
        })
        .catch(() => console.error('祝日データの取得に失敗しました。フォールバックを使用します。'));
}

const isHolidayOrWeekend = (d: Date) => {
    const day = d.getDay();
    if (day === 0 || day === 6) return true;
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const holidaysList = fetchedHolidays.length > 0 ? fetchedHolidays : fallbackHolidays;
    return holidaysList.includes(dateStr);
};

const getActualPayday = (year: number, month: number, paydaySetting: number) => {
    const safePayday = Math.max(1, Math.min(31, Math.floor(Number(paydaySetting) || 25)));
    let date = new Date(year, month, safePayday);
    if (date.getMonth() !== month) {
        date = new Date(year, month + 1, 0);
    }
    while (isHolidayOrWeekend(date)) {
        date.setDate(date.getDate() - 1);
    }
    return date;
};

const NON_REGULAR_CATEGORIES = [
    '特別支出',
    'コントロール',
    '投資',
    '貯金',
    '配当金',
    '臨時収入',
    '生活防衛へ',
    '生活防衛利用',
    '投資回収',
    '積立取崩',
    'プール金利用',
];

const DEFAULT_DIVIDEND_SETTINGS: DividendSettings = {
    mode: 'invest100',
    investRatio: 50,
    otherTarget: 'target',
};

const DEFAULT_PORTFOLIO: PortfolioData = {
    heldStocks: [],
    watchStocks: [],
    recommendedStocks: [],
    lastKnownUsdJpy: DEFAULT_USDJPY_FALLBACK,
    cachedStockValuationJpy: 0,
    cachedStockCostJpy: 0,
};

// --- Tactics Mode 定義コンテンツ ---
const UncontrolContent = () => (
    <div className="border-l-4 border-blue-500 pl-3">
        <h4 className="font-bold text-blue-600 dark:text-blue-400 mb-1 text-sm flex items-center gap-2">
            <span>🛡️</span> 1. 【義務】アンコントロール領域
            <span className="text-[10px] bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300 px-1.5 py-0.5 rounded ml-auto">旧：生活費</span>
        </h4>
        <p className="font-bold text-gray-800 dark:text-gray-200 mb-1">
            「自分の意思では金額も時期もコントロールできない出費」
        </p>
        <p className="mb-2 opacity-80">
            払わないと社会生活や健康に即座に悪影響が出るもの。ここは予算をオーバーしても仕方がない「聖域」です。
        </p>
        <div className="bg-white dark:bg-gray-700/50 p-3 rounded-lg space-y-1">
            <p><span className="font-bold text-blue-500">医療費・薬代</span>：急な体調不良はタイミングを選べません。定期の通院も健康維持のためには欠かせません。</p>
            <p><span className="font-bold text-blue-500">会費</span>：組織に属する以上、強制徴収です。</p>
            <p><span className="font-bold text-blue-500">冠婚葬祭</span>：避けることができません。</p>
            <p><span className="font-bold text-blue-500">サブスク・QOL維持</span>：自動引き落としなど。</p>
        </div>
    </div>
);

const ControlContent = () => (
    <div className="border-l-4 border-pink-500 pl-3">
        <h4 className="font-bold text-pink-600 dark:text-pink-400 mb-1 text-sm flex items-center gap-2">
            <span>🎮</span> 2. 【裁量】コントロール領域
            <span className="text-[10px] bg-pink-100 text-pink-600 dark:bg-pink-900/50 dark:text-pink-300 px-1.5 py-0.5 rounded ml-auto">旧：特別費</span>
        </h4>
        <p className="font-bold text-gray-800 dark:text-gray-200 mb-1">
            「買うか買わないか、あるいは金額を自分で決められる出費」
        </p>
        <p className="mb-2 opacity-80">
            ここが調整弁です。「義務」の出費が多かった月は、ここを削って枠内に収めます。
        </p>
        <div className="bg-white dark:bg-gray-700/50 p-3 rounded-lg space-y-1">
            <p><span className="font-bold text-pink-500">ジュース</span>：「今月買うか、来月まで我慢して水道水にするか」は選べます。</p>
            <p><span className="font-bold text-pink-500">家族や友人との外食</span>：「行く・行かない」を選べます。</p>
            <p><span className="font-bold text-pink-500">趣味のもの</span>：完全に自分の意思です。</p>
            <p><span className="font-bold text-pink-500">自分だけのおやつ</span>：我慢すれば0円にできます。</p>
        </div>
    </div>
);

const DefenseFundContent = () => (
    <div className="border-l-4 border-emerald-500 pl-3">
        <h4 className="font-bold text-emerald-600 dark:text-emerald-400 mb-1 text-sm flex items-center gap-2">
            <span>🏰</span> 3. 生活防衛資金
            <span className="text-[10px] bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300 px-1.5 py-0.5 rounded ml-auto">守る現金</span>
        </h4>
        <p className="font-bold text-gray-800 dark:text-gray-200 mb-1">
            「何かあっても生きていける心の安全装置」
        </p>
        <p className="mb-2 opacity-80">
            病気やケガで働けなくなった時や、急な大型出費に備えるための現金です。投資に回すお金とは完全に分けて守ります。
            <br />
            <span className="text-[10px] opacity-70">※基準額 = (アンコントロール予算 + コントロール予算) / 月</span>
        </p>
        <div className="bg-white dark:bg-gray-700/50 p-3 rounded-lg space-y-2">
            <div className="flex items-center gap-2">
                <span className="text-lg">🛡️</span>
                <div>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-xs">Lv.1 安心ライン (3ヶ月分)</p>
                    <p className="text-[10px] text-gray-500 dark:text-gray-400">一時的な休職や転職活動でも焦らずにいられる最低ライン。</p>
                </div>
            </div>
            <div className="flex items-center gap-2 border-t border-gray-100 dark:border-gray-600 pt-2">
                <span className="text-lg">🏰</span>
                <div>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-xs">Lv.2 盤石ライン (6ヶ月分)</p>
                    <p className="text-[10px] text-gray-500 dark:text-gray-400">長期療養や災害時でも生活水準を落とさず耐えられる鉄壁の守り。</p>
                </div>
            </div>
        </div>
    </div>
);

const TacticsGuide = ({ type }: { type: 'uncontrol' | 'control' | 'defense' | 'all' }) => (
    <div className="bg-gray-50 dark:bg-gray-800/50 p-5 rounded-2xl text-xs text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 leading-relaxed space-y-6">
        {(type === 'all' || type === 'uncontrol') && <UncontrolContent />}
        {(type === 'all' || type === 'control') && <ControlContent />}
        {(type === 'all' || type === 'defense') && <DefenseFundContent />}
    </div>
);

const HelpGuide = () => (
    <div className="bg-gray-50 dark:bg-gray-800/50 p-5 rounded-2xl text-xs text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 leading-relaxed space-y-6">
        <div>
            <h4 className="font-bold text-indigo-600 dark:text-indigo-400 mb-2 flex items-center gap-2 text-sm">
                <span className="text-lg">👛</span> 3つの財布とは？
            </h4>
            <p>お金を「使う目的」に合わせて分けて管理する方法です。</p>
            <ul className="mt-2 space-y-1 list-disc list-inside text-gray-500 dark:text-gray-400 pl-1">
                <li><span className="font-bold text-blue-500">生活費</span>：食費や日用品など、日々消えていくお金。</li>
                <li><span className="font-bold text-pink-500">特別費</span>：旅行や家電、冠婚葬祭など、人生を豊かにするお金。</li>
                <li><span className="font-bold text-emerald-500">生活防衛資金</span>：いざという時に備えて手をつけない守りのお金。</li>
                <li><span className="font-bold text-indigo-500">投資待機・資産</span>：NISA積立や個別株で増やすお金。</li>
            </ul>
        </div>
        <div>
            <h4 className="font-bold text-gray-700 dark:text-gray-200 mb-2 flex items-center gap-2">
                <span className="bg-gray-200 dark:bg-gray-700 w-5 h-5 rounded-full flex items-center justify-center text-[10px]">1</span>
                株管理（Finance）とも自動連動
            </h4>
            <p className="mb-1">
                上の切り替えボタンから「📈 株管理」を開いて株を売買・配当金登録すると、投資待機資金と資産額が自動で更新されます。
            </p>
        </div>
        <div>
            <h4 className="font-bold text-gray-700 dark:text-gray-200 mb-2 flex items-center gap-2">
                <span className="bg-gray-200 dark:bg-gray-700 w-5 h-5 rounded-full flex items-center justify-center text-[10px]">2</span>
                使ったお金を入力
            </h4>
            <p>
                <span className="font-bold">「カテゴリ」</span>を選んで、金額を入力して<span className="bg-blue-600 text-white px-1 py-0.5 rounded text-[10px]">決定</span>を押すだけ。
            </p>
        </div>
    </div>
);

export default function Home() {
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [activeView, setActiveView] = useState<'kakeibo' | 'assets' | 'finance'>('kakeibo');
    const [showMoreCategories, setShowMoreCategories] = useState(false);

    const [appMode, setAppMode] = useState<AppMode>('simple');
    const [totalMonthlyIncome, setTotalMonthlyIncome] = useState(0);
    const [livingBudgetMode, setLivingBudgetMode] = useState<BudgetMode>('daily');
    const [dailyBudget, setDailyBudget] = useState(1000);
    const [monthlyLivingBudget, setMonthlyLivingBudget] = useState(30000);

    const [payday, setPayday] = useState(25);
    const [monthlySavingTarget, setMonthlySavingTarget] = useState(0);
    const [monthlyDefenseTarget, setMonthlyDefenseTarget] = useState(0);
    const [monthlyInvestmentTarget, setMonthlyInvestmentTarget] = useState(0);
    const [lastProcessedPaydayState, setLastProcessedPaydayState] = useState('');

    const [surplusAction, setSurplusAction] = useState<SurplusAction>('invest');
    const [targetItem, setTargetItem] = useState<TargetItem | null>(null);
    const [tempIncomeInvestRatio, setTempIncomeInvestRatio] = useState(50);
    const [dividendSettings, setDividendSettings] = useState<DividendSettings>(DEFAULT_DIVIDEND_SETTINGS);

    const [balance, setBalance] = useState(0);
    const [savings, setSavings] = useState(0);
    const [defenseFund, setDefenseFund] = useState(0);
    const [investCash, setInvestCash] = useState(0);
    const [nisaTrustCost, setNisaTrustCost] = useState(0);
    const [nisaTrustValue, setNisaTrustValue] = useState<number | null>(null);
    const [investStock, setInvestStock] = useState(0);
    const [totalSpent, setTotalSpent] = useState(0);

    const [nisaSettings, setNisaSettings] = useState<NisaSettings>({
        enabled: false,
        amount: 0,
        day: 1,
        lastProcessedMonth: '',
    });
    const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
    const [monthlyBalances, setMonthlyBalances] = useState<MonthlyBalanceRecord[]>([]);

    // 株ポートフォリオ＆市場データ
    const [portfolio, setPortfolio] = useState<PortfolioData>(DEFAULT_PORTFOLIO);
    const [marketQuotes, setMarketQuotes] = useState<Record<string, MarketQuote>>({});
    const [usdJpy, setUsdJpy] = useState<number>(DEFAULT_USDJPY_FALLBACK);
    const [isFxFallback, setIsFxFallback] = useState(false);
    const [quotesUpdatedAt, setQuotesUpdatedAt] = useState('');
    const [quotesLoading, setQuotesLoading] = useState(false);

    // 入力・UI状態
    const [expense, setExpense] = useState('');
    const [memo, setMemo] = useState('');
    const [category, setCategory] = useState('食費');
    const [inputDate, setInputDate] = useState('');
    const [loading, setLoading] = useState(false);
    const [isSettingMode, setIsSettingMode] = useState(false);
    const [chartData, setChartData] = useState<{
        labels: string[];
        datasets: Array<{ data: number[]; backgroundColor: string[]; borderWidth: number }>;
    } | null>(null);
    const [history, setHistory] = useState<Transaction[]>([]);
    const [archives, setArchives] = useState<Archives>({});
    const [isCsvMode, setIsCsvMode] = useState(false);
    const [showAllHistory, setShowAllHistory] = useState(false);
    const [isTacticsMode, setIsTacticsMode] = useState(false);
    const [isUnlimitedArchive, setIsUnlimitedArchive] = useState(false);
    const [secretCode, setSecretCode] = useState('');

    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [editForm, setEditForm] = useState({ amount: 0, category: '', memo: '', date: '' });
    const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
    const [tacticsGuideType, setTacticsGuideType] = useState<'uncontrol' | 'control' | 'defense' | 'all' | null>(null);

    const [isRecoverModalOpen, setIsRecoverModalOpen] = useState(false);
    const [recoverAmount, setRecoverAmount] = useState('');
    const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
    const [withdrawAmount, setWithdrawAmount] = useState('');

    // 新規モーダル：生活防衛資金入金・取崩 / 投資信託評価額更新
    const [defenseModalMode, setDefenseModalMode] = useState<'deposit' | 'withdraw' | null>(null);
    const [defenseModalAmount, setDefenseModalAmount] = useState('');
    const [defenseModalMemo, setDefenseModalMemo] = useState('');
    const [isTrustModalOpen, setIsTrustModalOpen] = useState(false);
    const [trustValueInput, setTrustValueInput] = useState('');

    const [theme, setTheme] = useState<ThemeOption>(readStoredTheme);
    const systemDark = useSyncExternalStore(subscribeSystemDark, getSystemDark, () => false);
    const isDark = theme === 'dark' || (theme === 'system' && systemDark);
    const [tempResetValues, setTempResetValues] = useState<ResetValuesState>({
        living: 0,
        special: 0,
        defenseFund: 0,
        investCash: 0,
        nisaTrustCost: 0,
        nisaTrustValueInput: '',
    });

    const normalCategories = [
        '食費',
        '日用品',
        '趣味',
        '仕事',
        'その他',
        '特別支出',
        '投資',
        '貯金',
        '配当金',
        '臨時収入',
        '生活防衛へ',
        '生活防衛利用',
        '投資回収',
        '積立取崩',
        'プール金利用',
    ];
    const tacticsCategories = [
        'アンコントロール',
        'コントロール',
        '投資',
        '貯金',
        '配当金',
        '臨時収入',
        '生活防衛へ',
        '生活防衛利用',
        '投資回収',
        '積立取崩',
        'プール金利用',
    ];

    const categoryColors: Record<string, string> = {
        食費: '#f97316',
        日用品: '#06b6d4',
        趣味: '#ec4899',
        仕事: '#64748b',
        その他: '#94a3b8',
        特別支出: '#ef4444',
        アンコントロール: '#3b82f6',
        コントロール: '#ec4899',
        投資: '#8b5cf6',
        貯金: '#10b981',
        配当金: '#22c55e',
        臨時収入: '#fbbf24',
        生活防衛へ: '#14b8a6',
        生活防衛利用: '#0d9488',
        投資回収: '#6366f1',
        積立取崩: '#a5b4fc',
        プール金利用: '#f43f5e',
    };
    const getCategoryColor = (cat: string) => categoryColors[cat] || '#cbd5e1';

    useEffect(() => {
        const today = new Date();
        setInputDate(
            `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
        );
    }, []);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            setUser(currentUser);
            setAuthLoading(false);
        });
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        storeTheme(theme);
    }, [theme]);

    useEffect(() => {
        // systemDark は初回だけ仮の値になるため、ここでは端末の設定を直接読む
        const dark = theme === 'dark' || (theme === 'system' && getSystemDark());
        document.documentElement.classList.toggle('dark', dark);
        document
            .querySelector('meta[name="theme-color"]')
            ?.setAttribute('content', dark ? '#0f1d2b' : '#ffffff');
    }, [theme, systemDark]);

    useEffect(() => {
        if (isTacticsMode) {
            if (!tacticsCategories.includes(category)) setCategory('アンコントロール');
        } else {
            if (!normalCategories.includes(category)) setCategory('食費');
        }
    }, [isTacticsMode]);

    const handleLogin = async () => {
        try {
            const provider = new GoogleAuthProvider();
            await signInWithPopup(auth, provider);
        } catch (error) {
            console.error('Login Failed', error);
            alert('ログインに失敗しました');
        }
    };

    const handleLogout = async () => {
        try {
            await signOut(auth);
            setHistory([]);
            setBalance(0);
            setSavings(0);
            setDefenseFund(0);
            setInvestCash(0);
            setNisaTrustCost(0);
            setNisaTrustValue(null);
            setInvestStock(0);
            setMonthlyBalances([]);
            setPortfolio(DEFAULT_PORTFOLIO);
            setMarketQuotes({});
        } catch (error) {
            console.error(error);
        }
    };

    const calculateBudgetDistribution = () => {
        if (totalMonthlyIncome <= 0) {
            alert('総予算を入力してください');
            return;
        }
        const living = Math.floor(totalMonthlyIncome * 0.5);
        const special = Math.floor(totalMonthlyIncome * 0.2);
        const invest = Math.floor(totalMonthlyIncome * 0.3);

        if (livingBudgetMode === 'daily') {
            setDailyBudget(Math.floor(living / 30));
        } else {
            setMonthlyLivingBudget(living);
        }
        setMonthlySavingTarget(special);
        setMonthlyInvestmentTarget(invest);
    };

    // 市場株価一括取得＆評価額キャッシュ保存
    const fetchBatchQuotes = async (targetPortfolio: PortfolioData, forceRefresh = false) => {
        const allItems = [
            ...(targetPortfolio.heldStocks || []),
            ...(targetPortfolio.watchStocks || []),
            ...(targetPortfolio.recommendedStocks || []),
        ];
        if (allItems.length === 0) return;

        const tickers = Array.from(
            new Set(
                allItems
                    .map((s) => normalizeSymbolInput(s.symbol, s.type || s.currency).ticker)
                    .filter(Boolean)
            )
        );
        if (tickers.length === 0) return;

        setQuotesLoading(true);
        try {
            const res = await fetch('/api/stocks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'batch',
                    tickers,
                    forceRefresh,
                    fallbackUsdJpy: targetPortfolio.lastKnownUsdJpy || DEFAULT_USDJPY_FALLBACK,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) return;

            const nextQuotes: Record<string, MarketQuote> = data.quotes || {};
            const nextRate = Number(data.usdJpy) > 0 ? Number(data.usdJpy) : DEFAULT_USDJPY_FALLBACK;

            setMarketQuotes((prev) => ({ ...prev, ...nextQuotes }));
            setUsdJpy(nextRate);
            setIsFxFallback(Boolean(data.isFxFallback));
            if (data.updatedAt) setQuotesUpdatedAt(data.updatedAt);

            // 保有株の評価額キャッシュを更新
            let valuationSum = 0;
            let costSum = 0;
            (targetPortfolio.heldStocks || []).forEach((s) => {
                const norm = normalizeSymbolInput(s.symbol, s.type || s.currency);
                const q = norm.ticker ? nextQuotes[norm.ticker] : undefined;
                const enriched = buildEnrichedStock(s, q, nextRate);
                valuationSum += enriched.valuationJpy;
                costSum += enriched.costJpy;
            });

            if (user) {
                const nextPortfolio: PortfolioData = {
                    ...targetPortfolio,
                    lastKnownUsdJpy: nextRate,
                    cachedStockValuationJpy: valuationSum,
                    cachedStockCostJpy: costSum,
                };
                setPortfolio(nextPortfolio);
                const docRef = doc(db, 'users', user.uid);
                await updateDoc(docRef, {
                    'portfolio.lastKnownUsdJpy': nextRate,
                    'portfolio.cachedStockValuationJpy': valuationSum,
                    'portfolio.cachedStockCostJpy': costSum,
                }).catch(() => {});
            }
        } catch (err) {
            console.error('株価の取得に失敗しました', err);
        } finally {
            setQuotesLoading(false);
        }
    };

    const loadData = async () => {
        if (!user) return;
        setLoading(true);

        try {
            const docRef = doc(db, 'users', user.uid);
            const docSnap = await getDoc(docRef);

            let currentAppMode: AppMode = 'simple';
            let currentBudget = 1000;
            let currentMonthlyLiving = 30000;
            let currentMode: BudgetMode = 'daily';

            let currentPayday = 25;
            let currentMonthlySaving = 0;
            let currentMonthlyDefense = 0;
            let currentMonthlyInvestment = 0;

            let currentSavings = 0;
            let currentDefenseFund = 0;
            let currentInvestCash = 0;
            let currentNisaTrustCost = 0;
            let currentNisaTrustValue: number | null = null;
            let currentInvestStock = 0;
            let rawHistory: Transaction[] = [];
            let currentArchives: Archives = {};
            let currentSubs: Subscription[] = [];
            let currentNisa: NisaSettings = { enabled: false, amount: 0, day: 1, lastProcessedMonth: '' };
            let currentLastProcessedPayday = '';

            let currentSurplusAction: SurplusAction = 'invest';
            let currentTargetItem: TargetItem | null = null;
            let currentTempRatio = 50;
            let currentDividendSettings: DividendSettings = DEFAULT_DIVIDEND_SETTINGS;
            let currentUnlimitedArchive = false;

            let currentMonthlyBalances: MonthlyBalanceRecord[] = [];
            let currentPortfolio: PortfolioData = DEFAULT_PORTFOLIO;
            let isTacticsModeNow = false;

            if (docSnap.exists()) {
                const data = docSnap.data();
                const s = data.settings || {};

                currentAppMode = s.appMode || 'simple';
                currentBudget = s.dailyBudget || 1000;
                currentMonthlyLiving = s.monthlyLivingBudget || 30000;
                currentMode = s.livingBudgetMode || 'daily';

                currentPayday = s.payday || 25;
                currentMonthlySaving = s.monthlySavingTarget || 0;
                currentMonthlyDefense = s.monthlyDefenseTarget || 0;
                currentMonthlyInvestment = s.monthlyInvestmentTarget || 0;
                currentLastProcessedPayday = s.lastProcessedPayday || '';
                setTheme(s.theme || 'system');
                setIsCsvMode(s.isCsvMode || false);
                currentNisa = s.nisaSettings || currentNisa;
                isTacticsModeNow = currentAppMode === 'simple' ? false : s.isTacticsMode || false;
                setIsTacticsMode(isTacticsModeNow);
                currentUnlimitedArchive = s.isUnlimitedArchive || false;

                const rawSurplus = s.surplusAction || 'invest';
                currentSurplusAction = rawSurplus === 'save' ? 'invest' : rawSurplus;
                currentTargetItem = s.targetItem || null;
                currentTempRatio = s.tempIncomeInvestRatio !== undefined ? s.tempIncomeInvestRatio : 50;
                currentDividendSettings = s.dividendSettings
                    ? {
                          mode: s.dividendSettings.mode === 'split' ? 'split' : 'invest100',
                          investRatio: Number(s.dividendSettings.investRatio ?? 50),
                          otherTarget: s.dividendSettings.otherTarget === 'defense' ? 'defense' : 'target',
                      }
                    : DEFAULT_DIVIDEND_SETTINGS;

                setAppMode(currentAppMode);
                setDailyBudget(currentBudget);
                setMonthlyLivingBudget(currentMonthlyLiving);
                setLivingBudgetMode(currentMode);

                setPayday(currentPayday);
                setMonthlySavingTarget(currentMonthlySaving);
                setMonthlyDefenseTarget(currentMonthlyDefense);
                setMonthlyInvestmentTarget(currentMonthlyInvestment);
                setNisaSettings(currentNisa);
                setSurplusAction(currentSurplusAction);
                setTargetItem(currentTargetItem);
                setTempIncomeInvestRatio(currentTempRatio);
                setDividendSettings(currentDividendSettings);
                setIsUnlimitedArchive(currentUnlimitedArchive);

                currentSavings = data.savings_balance || 0;
                currentDefenseFund = data.defense_fund_balance ?? 0;
                currentInvestCash = data.invest_cash_balance ?? (data.investment_balance || 0);
                currentInvestStock = data.invest_stock_balance || 0;
                currentNisaTrustCost =
                    data.nisa_trust_cost !== undefined ? Number(data.nisa_trust_cost) || 0 : currentInvestStock;
                currentNisaTrustValue =
                    data.nisa_trust_value !== undefined && data.nisa_trust_value !== null
                        ? Number(data.nisa_trust_value)
                        : null;

                rawHistory = Array.isArray(data.history) ? data.history : [];
                currentArchives =
                    data.archives && typeof data.archives === 'object' && !Array.isArray(data.archives)
                        ? data.archives
                        : {};
                currentSubs = Array.isArray(data.subscriptions) ? data.subscriptions : [];
                currentMonthlyBalances = Array.isArray(data.monthlyBalances) ? data.monthlyBalances : [];

                if (data.portfolio && typeof data.portfolio === 'object') {
                    const p = data.portfolio;
                    currentPortfolio = {
                        heldStocks: Array.isArray(p.heldStocks) ? p.heldStocks : [],
                        watchStocks: Array.isArray(p.watchStocks) ? p.watchStocks : [],
                        recommendedStocks: Array.isArray(p.recommendedStocks) ? p.recommendedStocks : [],
                        lastKnownUsdJpy: Number(p.lastKnownUsdJpy) > 0 ? Number(p.lastKnownUsdJpy) : DEFAULT_USDJPY_FALLBACK,
                        cachedStockValuationJpy: Number(p.cachedStockValuationJpy) || 0,
                        cachedStockCostJpy: Number(p.cachedStockCostJpy) || 0,
                        gasConfig: p.gasConfig || undefined,
                    };
                }

                if (currentUnlimitedArchive) {
                    const dataSize = new Blob([JSON.stringify(data)]).size;
                    const warningThreshold = 950 * 1024;
                    if (dataSize > warningThreshold) {
                        alert(
                            `⚠️【データ容量警告】\n保存データが上限(1MB)に近づいています。(現在約${Math.round(
                                dataSize / 1024
                            )}KB)\n古い履歴やアーカイブを手動で削除してください。`
                        );
                    }
                }
            } else {
                await setDoc(docRef, {
                    savings_balance: 0,
                    defense_fund_balance: 0,
                    invest_cash_balance: 0,
                    invest_stock_balance: 0,
                    nisa_trust_cost: 0,
                    nisa_trust_value: null,
                    history: [],
                    settings: {},
                    archives: {},
                    subscriptions: [],
                    monthlyBalances: [],
                    portfolio: sanitizeForFirestore(DEFAULT_PORTFOLIO),
                });
            }

            const now = new Date();
            const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const currentMonthKey = `${now.getFullYear()}-${now.getMonth()}`;

            let targetPayday = getActualPayday(now.getFullYear(), now.getMonth(), currentPayday);
            if (todayZero.getTime() < targetPayday.getTime()) {
                targetPayday = getActualPayday(now.getFullYear(), now.getMonth() - 1, currentPayday);
            }
            const targetPaydayStr = `${targetPayday.getFullYear()}-${String(targetPayday.getMonth() + 1).padStart(2, '0')}-${String(targetPayday.getDate()).padStart(2, '0')}`;

            let dataModified = false;

            const addToSurplusDestination = (amt: number) => {
                if (amt <= 0) return;
                if (currentAppMode === 'technical') {
                    if (currentSurplusAction === 'defense') {
                        currentDefenseFund += amt;
                    } else if (currentSurplusAction === 'target' && currentTargetItem) {
                        currentTargetItem.currentAmount += amt;
                    } else {
                        currentInvestCash += amt;
                    }
                } else {
                    currentInvestCash += amt;
                }
            };

            // 1. 給料日ベースの処理
            if (currentLastProcessedPayday !== targetPaydayStr && currentLastProcessedPayday !== '') {
                const prevPayday = getActualPayday(targetPayday.getFullYear(), targetPayday.getMonth() - 1, currentPayday);

                const oldHistoryToArchive: Transaction[] = [];
                const keptHistory: Transaction[] = [];
                let prevRegularSpent = 0;

                rawHistory.forEach((item) => {
                    const itemDate = new Date(item.date);
                    if (itemDate < targetPayday) {
                        oldHistoryToArchive.push(item);
                        if (itemDate >= prevPayday && !NON_REGULAR_CATEGORIES.includes(item.category)) {
                            if (item.type === 'income') {
                                prevRegularSpent -= item.amount;
                            } else {
                                prevRegularSpent += item.amount;
                            }
                        }
                    } else {
                        keptHistory.push(item);
                    }
                });

                let surplus = 0;
                if (currentMode === 'daily') {
                    const diffDays = Math.ceil((targetPayday.getTime() - prevPayday.getTime()) / (1000 * 60 * 60 * 24));
                    surplus = diffDays * currentBudget - prevRegularSpent;
                } else {
                    surplus = currentMonthlyLiving - prevRegularSpent;
                }

                if (currentUnlimitedArchive) {
                    const prevPaydayStr = `${prevPayday.getFullYear()}/${String(prevPayday.getMonth() + 1).padStart(2, '0')}/${String(prevPayday.getDate()).padStart(2, '0')}`;
                    currentMonthlyBalances.push({
                        month: prevPaydayStr,
                        uncontrol: surplus,
                        control: currentSavings,
                    });
                }

                // 特別費の余剰金
                if (currentSavings > 0) {
                    addToSurplusDestination(currentSavings);
                    currentSavings = 0;
                }

                // 毎月の定期補充
                currentSavings += currentMonthlySaving;
                currentDefenseFund += currentMonthlyDefense;
                currentInvestCash += currentMonthlyInvestment;

                // 生活費の余剰金
                if (surplus > 0) {
                    addToSurplusDestination(surplus);
                } else if (surplus < 0) {
                    keptHistory.push({
                        amount: Math.abs(surplus),
                        category: isTacticsModeNow && currentAppMode === 'technical' ? 'アンコントロール' : 'その他',
                        memo: '前月からの予算オーバー分(前借り清算)',
                        date: targetPayday.toISOString(),
                        type: 'expense',
                    });
                }

                if (oldHistoryToArchive.length > 0) {
                    currentArchives[targetPaydayStr] = oldHistoryToArchive;
                }

                const sortedKeys = Object.keys(currentArchives).sort();
                if (!currentUnlimitedArchive && sortedKeys.length > 6) {
                    const newArchives: Archives = {};
                    sortedKeys.slice(-6).forEach((key) => (newArchives[key] = currentArchives[key]));
                    currentArchives = newArchives;
                }

                rawHistory = keptHistory;
                currentLastProcessedPayday = targetPaydayStr;
                dataModified = true;
            } else if (currentLastProcessedPayday === '') {
                currentLastProcessedPayday = targetPaydayStr;
                dataModified = true;
            }

            // 2. サブスク (月次処理)
            const todayDate = now.getDate();
            let updatedSubs = currentSubs;
            if (currentAppMode === 'technical') {
                updatedSubs = currentSubs.map((sub) => {
                    const isDue = sub.lastPaidMonth !== currentMonthKey;
                    const isTime = sub.payDay === '' || todayDate >= (sub.payDay as number);
                    if (isDue && isTime) {
                        dataModified = true;
                        const expenseVal = sub.amount;
                        if (sub.category === '特別支出' || sub.category === 'コントロール') currentSavings -= expenseVal;
                        else if (sub.category === '貯金') currentInvestCash -= expenseVal;
                        rawHistory.push({
                            amount: expenseVal,
                            category: sub.category,
                            memo: `[Sub] ${sub.name}`,
                            date: now.toISOString(),
                            type: 'expense',
                        });
                        return { ...sub, lastPaidMonth: currentMonthKey };
                    }
                    return sub;
                });
            }

            // 3. NISA (月次処理)
            if (
                currentAppMode === 'technical' &&
                currentNisa.enabled &&
                currentNisa.lastProcessedMonth !== currentMonthKey &&
                todayDate >= currentNisa.day
            ) {
                dataModified = true;
                currentInvestCash -= currentNisa.amount;
                currentNisaTrustCost += currentNisa.amount;
                if (currentNisaTrustValue !== null) {
                    currentNisaTrustValue += currentNisa.amount;
                }
                currentInvestStock += currentNisa.amount;
                rawHistory.push({
                    amount: currentNisa.amount,
                    category: '投資',
                    memo: '[Auto] NISA積立',
                    date: now.toISOString(),
                    type: 'transfer',
                });
                currentNisa = { ...currentNisa, lastProcessedMonth: currentMonthKey };
                setNisaSettings(currentNisa);
            }

            if (dataModified) {
                await updateDoc(docRef, {
                    savings_balance: currentSavings,
                    defense_fund_balance: currentDefenseFund,
                    invest_cash_balance: currentInvestCash,
                    invest_stock_balance: currentInvestStock,
                    nisa_trust_cost: currentNisaTrustCost,
                    nisa_trust_value: currentNisaTrustValue,
                    history: sanitizeForFirestore(rawHistory),
                    archives: sanitizeForFirestore(currentArchives),
                    subscriptions: sanitizeForFirestore(updatedSubs),
                    monthlyBalances: sanitizeForFirestore(currentMonthlyBalances),
                    'settings.lastProcessedPayday': currentLastProcessedPayday,
                    'settings.nisaSettings': sanitizeForFirestore(currentNisa),
                    'settings.targetItem': sanitizeForFirestore(currentTargetItem),
                });
            }

            setSavings(currentSavings);
            setDefenseFund(currentDefenseFund);
            setInvestCash(currentInvestCash);
            setNisaTrustCost(currentNisaTrustCost);
            setNisaTrustValue(currentNisaTrustValue);
            setInvestStock(currentInvestStock);
            setSubscriptions(updatedSubs);
            setArchives(currentArchives);
            setTargetItem(currentTargetItem);
            setMonthlyBalances(currentMonthlyBalances);
            setLastProcessedPaydayState(currentLastProcessedPayday);
            setPortfolio(currentPortfolio);
            if (currentPortfolio.lastKnownUsdJpy) {
                setUsdJpy(currentPortfolio.lastKnownUsdJpy);
            }

            const sortedHistory = [...rawHistory].sort(
                (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
            );
            setHistory(sortedHistory);

            // --- 残高計算 ---
            const currentCategories =
                isTacticsModeNow && currentAppMode === 'technical' ? tacticsCategories : normalCategories;
            const catTotals: { [key: string]: number } = {};
            currentCategories.forEach((c) => (catTotals[c] = 0));

            let totalAll = 0;
            let totalRegular = 0;

            rawHistory.forEach((item) => {
                if (item.type !== 'transfer') {
                    totalAll += item.amount;
                    if (catTotals[item.category] !== undefined) catTotals[item.category] += item.amount;
                    if (item.category === '投資回収' || item.category === '積立取崩') totalAll -= item.amount;

                    if (!NON_REGULAR_CATEGORIES.includes(item.category)) {
                        if (item.type === 'income') {
                            totalRegular -= item.amount;
                        } else {
                            totalRegular += item.amount;
                        }
                    }
                }
            });
            setTotalSpent(totalAll);

            let currentBalance = 0;
            if (currentMode === 'daily') {
                const daysFromStart = Math.floor((now.getTime() - targetPayday.getTime()) / (1000 * 60 * 60 * 24)) + 1;
                currentBalance = daysFromStart * currentBudget - totalRegular;
            } else {
                currentBalance = currentMonthlyLiving - totalRegular;
            }
            setBalance(currentBalance);

            setTempResetValues({
                living: currentBalance,
                special: currentSavings,
                defenseFund: currentDefenseFund,
                investCash: currentInvestCash,
                nisaTrustCost: currentNisaTrustCost,
                nisaTrustValueInput: currentNisaTrustValue !== null ? String(currentNisaTrustValue) : '',
            });

            const pieCategories = currentCategories.filter(
                (c) => catTotals[c] > 0 && !['臨時収入', '配当金', '投資回収', '積立取崩'].includes(c)
            );

            setChartData({
                labels: pieCategories,
                datasets: [
                    {
                        data: pieCategories.map((c) => catTotals[c]),
                        backgroundColor: pieCategories.map((c) => getCategoryColor(c)),
                        borderWidth: 0,
                    },
                ],
            });

            // 銘柄がある場合はバックグラウンドで最新株価を取得
            const hasAnyStocks =
                (currentPortfolio.heldStocks?.length || 0) +
                    (currentPortfolio.watchStocks?.length || 0) +
                    (currentPortfolio.recommendedStocks?.length || 0) >
                0;
            if (hasAnyStocks) {
                fetchBatchQuotes(currentPortfolio, false);
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (user) {
            loadData();
        }
    }, [user]);

    // NISA予約額の計算
    const nisaReserved = useMemo(() => {
        if (appMode !== 'technical') return 0;
        const now = new Date();
        const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        let targetPayday = getActualPayday(now.getFullYear(), now.getMonth(), payday);
        if (todayZero.getTime() < targetPayday.getTime()) {
            targetPayday = getActualPayday(now.getFullYear(), now.getMonth() - 1, payday);
        }
        const nextPayday = getActualPayday(targetPayday.getFullYear(), targetPayday.getMonth() + 1, payday);
        return calculateNisaReservedAmount(nisaSettings, targetPayday, nextPayday, now);
    }, [appMode, payday, nisaSettings]);

    const availableForStock = investCash - nisaReserved;

    // 個別株評価額（最新株価があればリアルタイム集計、なければキャッシュ値）
    const stockSummary = useMemo(() => {
        const held = portfolio.heldStocks || [];
        if (held.length === 0) {
            return { valuation: 0, cost: 0, profit: 0 };
        }
        const hasQuotes = Object.keys(marketQuotes).length > 0;
        if (!hasQuotes && portfolio.cachedStockValuationJpy !== undefined) {
            const val = portfolio.cachedStockValuationJpy || 0;
            const cost = portfolio.cachedStockCostJpy || 0;
            return { valuation: val, cost, profit: val - cost };
        }
        let val = 0;
        let cost = 0;
        held.forEach((s) => {
            const norm = normalizeSymbolInput(s.symbol, s.type || s.currency);
            const q = norm.ticker ? marketQuotes[norm.ticker] : undefined;
            const enriched = buildEnrichedStock(s, q, usdJpy);
            val += enriched.valuationJpy;
            cost += enriched.costJpy;
        });
        return { valuation: val, cost, profit: val - cost };
    }, [portfolio, marketQuotes, usdJpy]);

    // 投資信託の現在評価額（手動設定がなければ累計元本と同額）
    const effectiveNisaTrustValue = nisaTrustValue !== null ? nisaTrustValue : nisaTrustCost;
    const totalAssetInvestment = stockSummary.valuation + effectiveNisaTrustValue;
    const totalAssetProfit = stockSummary.profit + (effectiveNisaTrustValue - nisaTrustCost);

    // 株管理ナビゲーション用バッジ件数（保有株［買い増し対象］の到達件数 ＋ 購入検討の到達件数）
    const financeHitCount = useMemo(() => {
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const enrichList = (list: StockItem[] | undefined) =>
            (list || []).map((s) => {
                const norm = normalizeSymbolInput(s.symbol, s.type || s.currency);
                const q = norm.ticker ? marketQuotes[norm.ticker] : undefined;
                return buildEnrichedStock(s, q, rate);
            });
        const enrichedHeld = enrichList(portfolio.heldStocks);
        const enrichedWatch = enrichList(portfolio.watchStocks);
        return calcFinanceNavBadgeCount(enrichedHeld, enrichedWatch);
    }, [portfolio.heldStocks, portfolio.watchStocks, marketQuotes, usdJpy]);

    // --- 通常の支出・収入入力 ---
    const handlePayment = async () => {
        if (!user) return;
        const rawAmount = Number(expense);
        if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 1000000000) {
            alert('有効な金額（1〜10億）を入力してください');
            return;
        }
        const amount = Math.floor(rawAmount);
        const recordDate = new Date(inputDate);
        if (!inputDate || isNaN(recordDate.getTime())) {
            alert('有効な日付を選択してください');
            return;
        }
        const cleanMemo = memo.trim().slice(0, 200);
        try {
            const docRef = doc(db, 'users', user.uid);
            let newSavings = savings;
            let newDefenseFund = defenseFund;
            let newInvestCash = investCash;
            let newNisaTrustCost = nisaTrustCost;
            let newNisaTrustValue = nisaTrustValue;
            let newInvestStock = investStock;
            let type: 'expense' | 'income' | 'transfer' = 'expense';

            let newTargetItem = targetItem ? { ...targetItem } : null;
            let isSplit = false;
            let investAmt = amount;
            let poolAmt = 0;
            let defenseAmt = 0;
            let memoSuffix = '';

            if (category === '特別支出' || category === 'コントロール') {
                newSavings -= amount;
            } else if (category === 'プール金利用') {
                if (newTargetItem) {
                    newTargetItem.currentAmount = Math.max(0, newTargetItem.currentAmount - amount);
                }
            } else if (category === '貯金') {
                newInvestCash -= amount;
            } else if (category === '生活防衛へ') {
                newDefenseFund += amount;
                type = 'transfer';
            } else if (category === '生活防衛利用') {
                newDefenseFund = Math.max(0, newDefenseFund - amount);
                type = 'expense';
            } else if (category === '投資') {
                newInvestCash -= amount;
                newNisaTrustCost += amount;
                if (newNisaTrustValue !== null) newNisaTrustValue += amount;
                newInvestStock += amount;
                type = 'transfer';
            } else if (category === '配当金') {
                if (dividendSettings.mode === 'split') {
                    investAmt = Math.floor(amount * (dividendSettings.investRatio / 100));
                    const rest = amount - investAmt;
                    isSplit = true;
                    newInvestCash += investAmt;
                    if (dividendSettings.otherTarget === 'defense') {
                        defenseAmt = rest;
                        newDefenseFund += rest;
                        memoSuffix = '(投資/生活防衛按分)';
                    } else {
                        poolAmt = rest;
                        if (!newTargetItem) {
                            newTargetItem = { name: 'プール金', targetAmount: 100000, currentAmount: rest };
                        } else {
                            newTargetItem.currentAmount += rest;
                        }
                        memoSuffix = '(投資/プール按分)';
                    }
                } else {
                    newInvestCash += amount;
                }
                type = 'income';
            } else if (category === '臨時収入') {
                const normalizedSurplus = surplusAction === 'save' ? 'invest' : surplusAction;
                if (appMode === 'technical' && newTargetItem && normalizedSurplus === 'target') {
                    investAmt = Math.floor(amount * (tempIncomeInvestRatio / 100));
                    poolAmt = amount - investAmt;
                    isSplit = true;
                    newInvestCash += investAmt;
                    newTargetItem.currentAmount += poolAmt;
                    memoSuffix = '(投資/プール按分済)';
                } else {
                    newInvestCash += amount;
                }
                type = 'income';
            } else if (category === '投資回収') {
                newInvestCash += amount;
                newNisaTrustCost = Math.max(0, newNisaTrustCost - amount);
                if (newNisaTrustValue !== null) newNisaTrustValue = Math.max(0, newNisaTrustValue - amount);
                newInvestStock = Math.max(0, newInvestStock - amount);
                type = 'income';
            } else if (category === '積立取崩') {
                newSavings += amount;
                type = 'income';
            }

            const now = new Date();
            recordDate.setHours(now.getHours(), now.getMinutes());

            const newHistoryItem: Transaction = {
                amount,
                category,
                memo: cleanMemo,
                date: recordDate.toISOString(),
                type,
            };

            if (isSplit) {
                newHistoryItem.isSplit = true;
                newHistoryItem.investAmount = investAmt;
                if (poolAmt > 0) newHistoryItem.poolAmount = poolAmt;
                if (defenseAmt > 0) newHistoryItem.defenseAmount = defenseAmt;
                newHistoryItem.memo = cleanMemo ? `${cleanMemo} ${memoSuffix}` : memoSuffix;
            }

            const newHistory = [...history, newHistoryItem];

            const updatePayload: Record<string, unknown> = {
                history: sanitizeForFirestore(newHistory),
                savings_balance: newSavings,
                defense_fund_balance: newDefenseFund,
                invest_cash_balance: newInvestCash,
                nisa_trust_cost: newNisaTrustCost,
                nisa_trust_value: newNisaTrustValue,
                invest_stock_balance: newInvestStock,
            };

            if ((isSplit || category === 'プール金利用') && newTargetItem) {
                updatePayload['settings.targetItem'] = sanitizeForFirestore(newTargetItem);
                setTargetItem(newTargetItem);
            }

            await updateDoc(docRef, updatePayload);

            setExpense('');
            setMemo('');
            loadData();
        } catch {
            alert('保存に失敗しました');
        }
    };

    const handleRecover = async () => {
        if (!user) return;
        const rawAmount = Number(recoverAmount);
        if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
            alert('有効な金額を入力してください');
            return;
        }
        const amount = Math.floor(rawAmount);
        if (amount > effectiveNisaTrustValue) {
            alert('投資信託の残高を超えています');
            return;
        }

        try {
            const docRef = doc(db, 'users', user.uid);
            const newCost = Math.max(0, nisaTrustCost - amount);
            const newVal = nisaTrustValue !== null ? Math.max(0, nisaTrustValue - amount) : null;
            const newInvestStock = Math.max(0, investStock - amount);
            const newInvestCash = investCash + amount;
            const now = new Date();

            const newHistory = [
                ...history,
                {
                    amount,
                    category: '投資回収',
                    memo: '投資信託から待機資金へ回収',
                    date: now.toISOString(),
                    type: 'income' as const,
                },
            ];

            await updateDoc(docRef, {
                nisa_trust_cost: newCost,
                nisa_trust_value: newVal,
                invest_stock_balance: newInvestStock,
                invest_cash_balance: newInvestCash,
                history: sanitizeForFirestore(newHistory),
            });

            setIsRecoverModalOpen(false);
            setRecoverAmount('');
            loadData();
        } catch {
            alert('回収処理に失敗しました');
        }
    };

    const handleDefenseModalSubmit = async () => {
        if (!user || !defenseModalMode) return;
        const rawAmount = Number(defenseModalAmount);
        if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
            alert('有効な金額を入力してください');
            return;
        }
        const amount = Math.floor(rawAmount);
        if (defenseModalMode === 'withdraw' && amount > defenseFund) {
            alert('現在の生活防衛資金残高を超えています');
            return;
        }

        try {
            const docRef = doc(db, 'users', user.uid);
            const nextDefense =
                defenseModalMode === 'deposit' ? defenseFund + amount : defenseFund - amount;
            const newRecord: Transaction = {
                amount,
                category: defenseModalMode === 'deposit' ? '生活防衛へ' : '生活防衛利用',
                memo:
                    defenseModalMemo.trim() ||
                    (defenseModalMode === 'deposit' ? '生活防衛資金へ入金' : '生活防衛資金から利用'),
                date: new Date().toISOString(),
                type: defenseModalMode === 'deposit' ? 'transfer' : 'expense',
            };
            const newHistory = [...history, newRecord];

            await updateDoc(docRef, {
                defense_fund_balance: nextDefense,
                history: sanitizeForFirestore(newHistory),
            });

            setDefenseModalMode(null);
            setDefenseModalAmount('');
            setDefenseModalMemo('');
            loadData();
        } catch {
            alert('生活防衛資金の更新に失敗しました');
        }
    };

    const handleSaveTrustValue = async () => {
        if (!user) return;
        const trimmed = trustValueInput.trim();
        let nextVal: number | null = null;
        if (trimmed !== '') {
            const num = Number(trimmed);
            if (!Number.isFinite(num) || num < 0) {
                alert('0以上の正しい金額を入力してください（空欄で元本と同額に戻ります）');
                return;
            }
            nextVal = Math.floor(num);
        }
        try {
            const docRef = doc(db, 'users', user.uid);
            await updateDoc(docRef, { nisa_trust_value: nextVal });
            setNisaTrustValue(nextVal);
            setIsTrustModalOpen(false);
            loadData();
        } catch {
            alert('評価額の保存に失敗しました');
        }
    };

    const handlePurchaseTarget = async () => {
        if (!user || !targetItem) return;

        const confirmPurchase = confirm(
            `「${targetItem.name}」を取り崩しますか？\nプール金残高(${targetItem.currentAmount.toLocaleString()}円)を使用して支出を記録し、残高を0にリセットします。\n※特別費(コントロール)には影響しません。`
        );
        if (!confirmPurchase) return;

        try {
            const docRef = doc(db, 'users', user.uid);
            const now = new Date();
            const purchaseAmount = targetItem.currentAmount;

            const withdrawRecord: Transaction = {
                amount: purchaseAmount,
                category: 'プール金利用',
                memo: `プール金より: ${targetItem.name}`,
                date: now.toISOString(),
                type: 'expense',
            };

            const newHistory = [...history, withdrawRecord];
            const newSettings = {
                ...((await getDoc(docRef)).data()?.settings || {}),
                targetItem: { ...targetItem, currentAmount: 0 },
            };

            await updateDoc(docRef, {
                history: sanitizeForFirestore(newHistory),
                settings: sanitizeForFirestore(newSettings),
            });

            setTargetItem({ ...targetItem, currentAmount: 0 });
            loadData();
            alert(`「${targetItem.name}」の取り崩しを記録しました。`);
        } catch {
            alert('購入処理に失敗しました');
        }
    };

    const handlePartialWithdraw = async () => {
        if (!user || !targetItem) return;
        const rawAmount = Number(withdrawAmount);

        if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
            alert('有効な金額を入力してください');
            return;
        }
        const amount = Math.floor(rawAmount);
        if (amount > targetItem.currentAmount) {
            alert('現在の積立額を超えています');
            return;
        }

        try {
            const docRef = doc(db, 'users', user.uid);
            const now = new Date();

            const withdrawRecord: Transaction = {
                amount,
                category: 'プール金利用',
                memo: `プール金一部利用: ${targetItem.name}`,
                date: now.toISOString(),
                type: 'expense',
            };

            const newHistory = [...history, withdrawRecord];
            const newCurrentAmount = targetItem.currentAmount - amount;

            const newSettings = {
                ...((await getDoc(docRef)).data()?.settings || {}),
                targetItem: { ...targetItem, currentAmount: newCurrentAmount },
            };

            await updateDoc(docRef, {
                history: sanitizeForFirestore(newHistory),
                settings: sanitizeForFirestore(newSettings),
            });

            setTargetItem({ ...targetItem, currentAmount: newCurrentAmount });
            setIsWithdrawModalOpen(false);
            setWithdrawAmount('');
            loadData();
            alert(`「${targetItem.name}」から ${amount.toLocaleString()}円 を取り崩しました。`);
        } catch {
            alert('取り崩し処理に失敗しました');
        }
    };

    const handleUpdateSettings = async () => {
        if (!user) return;
        try {
            const docRef = doc(db, 'users', user.uid);
            const confirmAdd = confirm(`設定を更新しますか？\n(残高リセット値も適用されます)`);
            if (!confirmAdd) return;

            const safePayday = Math.max(1, Math.min(31, Math.floor(Number(payday) || 25)));
            const safeNisa = {
                ...nisaSettings,
                amount: Math.max(0, Math.min(100000000, Math.floor(Number(nisaSettings.amount) || 0))),
                day: Math.max(1, Math.min(31, Math.floor(Number(nisaSettings.day) || 1))),
            };
            const safeRatio = Math.max(0, Math.min(100, Math.floor(Number(tempIncomeInvestRatio) || 0)));
            const safeDailyBudget = Math.max(0, Math.min(100000000, Math.floor(Number(dailyBudget) || 0)));
            const safeMonthlyLivingBudget = Math.max(0, Math.min(1000000000, Math.floor(Number(monthlyLivingBudget) || 0)));
            const safeMonthlySavingTarget = Math.max(0, Math.min(1000000000, Math.floor(Number(monthlySavingTarget) || 0)));
            const safeMonthlyDefenseTarget = Math.max(0, Math.min(1000000000, Math.floor(Number(monthlyDefenseTarget) || 0)));
            const safeMonthlyInvestmentTarget = Math.max(0, Math.min(1000000000, Math.floor(Number(monthlyInvestmentTarget) || 0)));
            const safeTargetItem = targetItem
                ? {
                      name: String(targetItem.name || '').trim().slice(0, 50),
                      targetAmount: Math.max(0, Math.min(1000000000, Math.floor(Number(targetItem.targetAmount) || 0))),
                      currentAmount: Math.max(0, Math.min(1000000000, Math.floor(Number(targetItem.currentAmount) || 0))),
                  }
                : null;

            const newSettings = {
                appMode,
                tempIncomeInvestRatio: safeRatio,
                dividendSettings: {
                    mode: dividendSettings.mode,
                    investRatio: Math.max(0, Math.min(100, Math.floor(Number(dividendSettings.investRatio) || 0))),
                    otherTarget: dividendSettings.otherTarget,
                },
                dailyBudget: safeDailyBudget,
                monthlyLivingBudget: safeMonthlyLivingBudget,
                livingBudgetMode,
                payday: safePayday,
                monthlySavingTarget: safeMonthlySavingTarget,
                monthlyDefenseTarget: safeMonthlyDefenseTarget,
                monthlyInvestmentTarget: safeMonthlyInvestmentTarget,
                isCsvMode,
                theme,
                nisaSettings: safeNisa,
                isTacticsMode: appMode === 'simple' ? false : isTacticsMode,
                isUnlimitedArchive,
                surplusAction: surplusAction === 'save' ? 'invest' : surplusAction,
                targetItem: safeTargetItem,
                lastProcessedPayday: lastProcessedPaydayState,
            };

            const safeResetLiving = Number.isFinite(Number(tempResetValues.living))
                ? Math.floor(Number(tempResetValues.living))
                : balance;
            const safeResetSpecial = Number.isFinite(Number(tempResetValues.special))
                ? Math.floor(Number(tempResetValues.special))
                : savings;
            const safeResetDefenseFund = Number.isFinite(Number(tempResetValues.defenseFund))
                ? Math.floor(Number(tempResetValues.defenseFund))
                : defenseFund;
            const safeResetInvestCash = Number.isFinite(Number(tempResetValues.investCash))
                ? Math.floor(Number(tempResetValues.investCash))
                : investCash;
            const safeResetTrustCost = Number.isFinite(Number(tempResetValues.nisaTrustCost))
                ? Math.max(0, Math.floor(Number(tempResetValues.nisaTrustCost)))
                : nisaTrustCost;
            const trimmedTrustVal = tempResetValues.nisaTrustValueInput.trim();
            const safeResetTrustVal =
                trimmedTrustVal === ''
                    ? null
                    : Number.isFinite(Number(trimmedTrustVal))
                    ? Math.max(0, Math.floor(Number(trimmedTrustVal)))
                    : nisaTrustValue;

            const diff = safeResetLiving - balance;
            const newHistory = [...history];
            if (diff !== 0) {
                newHistory.push({
                    amount: Math.abs(diff),
                    category: 'その他',
                    memo: '手動による残高調整',
                    date: new Date().toISOString(),
                    type: diff > 0 ? 'income' : 'expense',
                });
            }

            await updateDoc(docRef, {
                settings: sanitizeForFirestore(newSettings),
                subscriptions: sanitizeForFirestore(subscriptions),
                savings_balance: safeResetSpecial,
                defense_fund_balance: safeResetDefenseFund,
                invest_cash_balance: safeResetInvestCash,
                nisa_trust_cost: safeResetTrustCost,
                nisa_trust_value: safeResetTrustVal,
                invest_stock_balance: safeResetTrustCost,
                history: sanitizeForFirestore(newHistory),
            });

            setIsSettingMode(false);
            loadData();
        } catch {
            alert('更新失敗');
        }
    };

    const deleteItem = async (index: number) => {
        if (!user) return;
        if (!confirm('削除しますか？')) return;
        const item = history[index];

        const docRef = doc(db, 'users', user.uid);
        const docSnap = await getDoc(docRef);
        const currentData = docSnap.data();
        const currentSettings = currentData?.settings || {};
        const currentTargetItem = currentSettings.targetItem ? { ...currentSettings.targetItem } : null;

        let ns = savings;
        let ndf = defenseFund;
        let nic = investCash;
        let ntc = nisaTrustCost;
        let ntv = nisaTrustValue;
        let nis = investStock;

        if (item.category === '特別支出' || item.category === 'コントロール') ns += item.amount;
        else if (item.category === 'プール金利用') {
            if (currentTargetItem) currentTargetItem.currentAmount += item.amount;
        } else if (item.category === '貯金') nic += item.amount;
        else if (item.category === '生活防衛へ') ndf = Math.max(0, ndf - item.amount);
        else if (item.category === '生活防衛利用') ndf += item.amount;
        else if (item.category === '投資') {
            nic += item.amount;
            if (!item.stockSymbol) {
                ntc = Math.max(0, ntc - item.amount);
                if (ntv !== null) ntv = Math.max(0, ntv - item.amount);
                nis = Math.max(0, nis - item.amount);
            }
        } else if (item.category === '配当金' || item.category === '臨時収入') {
            if (item.isSplit) {
                nic -= item.investAmount || 0;
                if (currentTargetItem && item.poolAmount) {
                    currentTargetItem.currentAmount = Math.max(0, currentTargetItem.currentAmount - item.poolAmount);
                }
                if (item.defenseAmount) {
                    ndf = Math.max(0, ndf - item.defenseAmount);
                }
            } else {
                nic -= item.amount;
            }
        } else if (item.category === '投資回収') {
            nic -= item.amount;
            if (!item.stockSymbol) {
                ntc += item.amount;
                if (ntv !== null) ntv += item.amount;
                nis += item.amount;
            }
        } else if (item.category === '積立取崩') {
            ns -= item.amount;
        }

        const newH = history.filter((_, i) => i !== index);

        const updatePayload: Record<string, unknown> = {
            history: sanitizeForFirestore(newH),
            savings_balance: ns,
            defense_fund_balance: ndf,
            invest_cash_balance: nic,
            nisa_trust_cost: ntc,
            nisa_trust_value: ntv,
            invest_stock_balance: nis,
        };
        if (item.isSplit || item.category === 'プール金利用') {
            updatePayload['settings.targetItem'] = sanitizeForFirestore(currentTargetItem);
        }

        await updateDoc(docRef, updatePayload);
        loadData();
    };

    const startEdit = (index: number) => {
        const item = history[index];
        setEditIndex(index);
        setEditForm({
            amount: item.amount,
            category: item.category,
            memo: item.memo,
            date: new Date(item.date).toISOString().split('T')[0],
        });
        setIsEditModalOpen(true);
    };

    const handleUpdateTransaction = async () => {
        if (editIndex === null || !user) return;

        const rawNewAmount = Number(editForm.amount);
        if (!Number.isFinite(rawNewAmount) || rawNewAmount <= 0 || rawNewAmount > 1000000000) {
            alert('有効な金額（1〜10億の正の数値）を入力してください');
            return;
        }
        const newAmount = Math.floor(rawNewAmount);

        const updateDate = new Date(editForm.date);
        if (!editForm.date || isNaN(updateDate.getTime())) {
            alert('有効な日付を選択してください');
            return;
        }

        const allowedAllCategories = Array.from(new Set([...normalCategories, ...tacticsCategories]));
        if (!allowedAllCategories.includes(editForm.category)) {
            alert('無効なカテゴリです');
            return;
        }

        const cleanEditMemo = String(editForm.memo || '').trim().slice(0, 200);

        try {
            const docRef = doc(db, 'users', user.uid);
            const docSnap = await getDoc(docRef);
            const currentSettings = docSnap.data()?.settings || {};
            let currentTargetItem = currentSettings.targetItem ? { ...currentSettings.targetItem } : null;

            const oldItem = history[editIndex];
            let ns = savings;
            let ndf = defenseFund;
            let nic = investCash;
            let ntc = nisaTrustCost;
            let ntv = nisaTrustValue;
            let nis = investStock;

            // 1. 旧トランザクションの巻き戻し
            if (oldItem.category === '特別支出' || oldItem.category === 'コントロール') ns += oldItem.amount;
            else if (oldItem.category === 'プール金利用') {
                if (currentTargetItem) currentTargetItem.currentAmount += oldItem.amount;
            } else if (oldItem.category === '貯金') nic += oldItem.amount;
            else if (oldItem.category === '生活防衛へ') ndf = Math.max(0, ndf - oldItem.amount);
            else if (oldItem.category === '生活防衛利用') ndf += oldItem.amount;
            else if (oldItem.category === '投資') {
                nic += oldItem.amount;
                if (!oldItem.stockSymbol) {
                    ntc = Math.max(0, ntc - oldItem.amount);
                    if (ntv !== null) ntv = Math.max(0, ntv - oldItem.amount);
                    nis = Math.max(0, nis - oldItem.amount);
                }
            } else if (oldItem.category === '配当金' || oldItem.category === '臨時収入') {
                if (oldItem.isSplit) {
                    nic -= oldItem.investAmount || 0;
                    if (currentTargetItem && oldItem.poolAmount) {
                        currentTargetItem.currentAmount = Math.max(
                            0,
                            currentTargetItem.currentAmount - oldItem.poolAmount
                        );
                    }
                    if (oldItem.defenseAmount) {
                        ndf = Math.max(0, ndf - oldItem.defenseAmount);
                    }
                } else {
                    nic -= oldItem.amount;
                }
            } else if (oldItem.category === '投資回収') {
                nic -= oldItem.amount;
                if (!oldItem.stockSymbol) {
                    ntc += oldItem.amount;
                    if (ntv !== null) ntv += oldItem.amount;
                    nis += oldItem.amount;
                }
            } else if (oldItem.category === '積立取崩') {
                ns -= oldItem.amount;
            }

            // 2. 新トランザクションの適用
            let isNewSplit = false;
            let newInvestAmt = newAmount;
            let newPoolAmt = 0;
            let newDefenseAmt = 0;
            const normalizedSurplus = surplusAction === 'save' ? 'invest' : surplusAction;

            if (editForm.category === '特別支出' || editForm.category === 'コントロール') ns -= newAmount;
            else if (editForm.category === 'プール金利用') {
                if (currentTargetItem) currentTargetItem.currentAmount = Math.max(0, currentTargetItem.currentAmount - newAmount);
            } else if (editForm.category === '貯金') nic -= newAmount;
            else if (editForm.category === '生活防衛へ') ndf += newAmount;
            else if (editForm.category === '生活防衛利用') ndf = Math.max(0, ndf - newAmount);
            else if (editForm.category === '投資') {
                nic -= newAmount;
                if (!oldItem.stockSymbol) {
                    ntc += newAmount;
                    if (ntv !== null) ntv += newAmount;
                    nis += newAmount;
                }
            } else if (editForm.category === '配当金') {
                if (dividendSettings.mode === 'split') {
                    newInvestAmt = Math.floor(newAmount * (dividendSettings.investRatio / 100));
                    const rest = newAmount - newInvestAmt;
                    isNewSplit = true;
                    nic += newInvestAmt;
                    if (dividendSettings.otherTarget === 'defense') {
                        newDefenseAmt = rest;
                        ndf += rest;
                    } else {
                        newPoolAmt = rest;
                        if (!currentTargetItem) {
                            currentTargetItem = { name: 'プール金', targetAmount: 100000, currentAmount: rest };
                        } else {
                            currentTargetItem.currentAmount += rest;
                        }
                    }
                } else {
                    nic += newAmount;
                }
            } else if (editForm.category === '臨時収入') {
                if (appMode === 'technical' && currentTargetItem && normalizedSurplus === 'target') {
                    newInvestAmt = Math.floor(newAmount * (tempIncomeInvestRatio / 100));
                    newPoolAmt = newAmount - newInvestAmt;
                    isNewSplit = true;
                    nic += newInvestAmt;
                    currentTargetItem.currentAmount += newPoolAmt;
                } else {
                    nic += newAmount;
                }
            } else if (editForm.category === '投資回収') {
                nic += newAmount;
                if (!oldItem.stockSymbol) {
                    ntc = Math.max(0, ntc - newAmount);
                    if (ntv !== null) ntv = Math.max(0, ntv - newAmount);
                    nis = Math.max(0, nis - newAmount);
                }
            } else if (editForm.category === '積立取崩') {
                ns += newAmount;
            }

            let newType: 'expense' | 'income' | 'transfer' = 'expense';
            if (editForm.category === '投資' || editForm.category === '生活防衛へ') newType = 'transfer';
            else if (
                editForm.category === '臨時収入' ||
                editForm.category === '配当金' ||
                editForm.category === '投資回収' ||
                editForm.category === '積立取崩'
            ) {
                newType = 'income';
            } else if (editForm.category === 'その他' && oldItem.type === 'income') {
                newType = 'income';
            }

            const newHistory = [...history];
            const now = new Date();
            updateDate.setHours(now.getHours(), now.getMinutes());

            const updatedHistoryItem: Transaction = {
                amount: newAmount,
                category: editForm.category,
                memo: cleanEditMemo,
                date: updateDate.toISOString(),
                type: newType,
                stockSymbol: oldItem.stockSymbol,
            };

            if (isNewSplit) {
                updatedHistoryItem.isSplit = true;
                updatedHistoryItem.investAmount = newInvestAmt;
                if (newPoolAmt > 0) updatedHistoryItem.poolAmount = newPoolAmt;
                if (newDefenseAmt > 0) updatedHistoryItem.defenseAmount = newDefenseAmt;
            }

            newHistory[editIndex] = updatedHistoryItem;

            const updatePayload: Record<string, unknown> = {
                history: sanitizeForFirestore(newHistory),
                savings_balance: ns,
                defense_fund_balance: ndf,
                invest_cash_balance: nic,
                nisa_trust_cost: ntc,
                nisa_trust_value: ntv,
                invest_stock_balance: nis,
            };

            if (
                oldItem.isSplit ||
                isNewSplit ||
                oldItem.category === 'プール金利用' ||
                editForm.category === 'プール金利用'
            ) {
                updatePayload['settings.targetItem'] = sanitizeForFirestore(currentTargetItem);
            }

            await updateDoc(docRef, updatePayload);

            setIsEditModalOpen(false);
            setEditIndex(null);
            loadData();
        } catch {
            alert('更新に失敗しました');
        }
    };

    // --- Finance画面との連動ハンドラ群 ---
    const handleUpdatePortfolio = async (nextPortfolio: PortfolioData) => {
        if (!user) return;
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        let valuationSum = 0;
        let costSum = 0;
        (nextPortfolio.heldStocks || []).forEach((s) => {
            const norm = normalizeSymbolInput(s.symbol, s.type || s.currency);
            const q = norm.ticker ? marketQuotes[norm.ticker] : undefined;
            const enriched = buildEnrichedStock(s, q, rate);
            valuationSum += enriched.valuationJpy;
            costSum += enriched.costJpy;
        });

        const payloadPortfolio: PortfolioData = {
            ...nextPortfolio,
            lastKnownUsdJpy: rate,
            cachedStockValuationJpy: valuationSum,
            cachedStockCostJpy: costSum,
        };
        setPortfolio(payloadPortfolio);
        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, {
            portfolio: sanitizeForFirestore(payloadPortfolio),
        });
    };

    const handleTradeBuyExisting = async (params: {
        targetSheet: 'held' | 'watch';
        stockId: string;
        shares: number;
        price: number;
        purchaseDate: string;
        deductFromWallet: boolean;
    }): Promise<string> => {
        if (!user) return '未ログインです';
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const nextHeld = [...(portfolio.heldStocks || [])];
        let nextWatch = [...(portfolio.watchStocks || [])];
        let boughtName = '';
        let boughtSymbol = '';
        let isUS = false;

        if (params.targetSheet === 'watch') {
            const w = nextWatch.find((s) => s.id === params.stockId);
            if (!w) throw new Error('購入検討銘柄が見つかりません');
            boughtName = w.name;
            boughtSymbol = w.symbol;
            isUS = w.isUS;
            nextWatch = nextWatch.filter((s) => s.id !== params.stockId);

            const key = canonicalSymbolKey(w.symbol);
            const existingIdx = nextHeld.findIndex((h) => canonicalSymbolKey(h.symbol) === key);
            if (existingIdx >= 0) {
                const ex = nextHeld[existingIdx];
                const newShares = ex.shares + params.shares;
                const newAvg =
                    Math.round(((ex.shares * ex.avgPrice + params.shares * params.price) / newShares) * 100) / 100;
                nextHeld[existingIdx] = {
                    ...ex,
                    shares: newShares,
                    avgPrice: newAvg,
                    isTarget: true,
                    strategyFloors: mergeStrategyFloors(ex.strategyFloors, w.strategyFloors),
                    sector: ex.sector || w.sector,
                    purchaseDate: ex.purchaseDate || params.purchaseDate,
                    exitPrice: ex.exitPrice ?? w.exitPrice,
                    probeLow: ex.probeLow ?? w.probeLow,
                    probeHigh: ex.probeHigh ?? w.probeHigh,
                    coreLow: ex.coreLow ?? w.coreLow,
                    coreHigh: ex.coreHigh ?? w.coreHigh,
                    memo: ex.memo || w.memo,
                };
            } else {
                nextHeld.push({
                    ...w,
                    id: generateStockId(w.symbol, 'held'),
                    sheetTarget: 'held',
                    account: !w.account || w.account === '購入検討中' ? 'NISA成長投資枠' : w.account,
                    shares: params.shares,
                    avgPrice: params.price,
                    isTarget: true,
                    purchaseDate: params.purchaseDate || normalizePurchaseDate(new Date().toISOString()),
                });
            }
        } else {
            const idx = nextHeld.findIndex((s) => s.id === params.stockId);
            if (idx < 0) throw new Error('保有銘柄が見つかりません');
            const ex = nextHeld[idx];
            boughtName = ex.name;
            boughtSymbol = ex.symbol;
            isUS = ex.isUS;
            const newShares = ex.shares + params.shares;
            const newAvg =
                Math.round(((ex.shares * ex.avgPrice + params.shares * params.price) / newShares) * 100) / 100;
            nextHeld[idx] = {
                ...ex,
                shares: newShares,
                avgPrice: newAvg,
                purchaseDate: params.purchaseDate || ex.purchaseDate,
            };
        }

        const costJpy = Math.round(params.shares * params.price * (isUS ? rate : 1));
        let nextInvestCash = investCash;
        const nextHistory = [...history];
        if (params.deductFromWallet) {
            nextInvestCash -= costJpy;
            nextHistory.push({
                amount: costJpy,
                category: '投資',
                memo: `[株購入] ${boughtName} (${boughtSymbol}) ${params.shares}株`,
                date: new Date().toISOString(),
                type: 'transfer',
                stockSymbol: boughtSymbol,
            });
        }

        const nextPortfolio: PortfolioData = {
            ...portfolio,
            heldStocks: nextHeld,
            watchStocks: nextWatch,
        };

        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, {
            portfolio: sanitizeForFirestore(nextPortfolio),
            invest_cash_balance: nextInvestCash,
            history: sanitizeForFirestore(nextHistory),
        });

        setPortfolio(nextPortfolio);
        setInvestCash(nextInvestCash);
        setHistory([...nextHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(nextPortfolio, false);

        return params.deductFromWallet
            ? `✅ 「${boughtName}」を購入登録し、投資待機資金から ¥${costJpy.toLocaleString()} を差し引きました`
            : `✅ 「${boughtName}」を保有銘柄に登録しました`;
    };

    const handleTradeSell = async (params: {
        stockId: string;
        shares: number;
        price: number;
        returnToWallet: boolean;
    }): Promise<string> => {
        if (!user) return '未ログインです';
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const target = (portfolio.heldStocks || []).find((s) => s.id === params.stockId);
        if (!target) throw new Error('保有銘柄が見つかりません');
        if (params.shares > target.shares) throw new Error('売却株数が保有株数を超えています');

        const remaining = target.shares - params.shares;
        const nextHeld =
            remaining <= 0
                ? (portfolio.heldStocks || []).filter((s) => s.id !== params.stockId)
                : (portfolio.heldStocks || []).map((s) =>
                      s.id === params.stockId ? { ...s, shares: remaining } : s
                  );

        const fx = target.isUS ? rate : 1;
        const proceedsJpy = Math.round(params.shares * params.price * fx);
        const profitJpy = Math.round((params.price - target.avgPrice) * params.shares * fx);

        let nextInvestCash = investCash;
        const nextHistory = [...history];
        if (params.returnToWallet) {
            nextInvestCash += proceedsJpy;
            nextHistory.push({
                amount: proceedsJpy,
                category: '投資回収',
                memo: `[株売却] ${target.name} (${target.symbol}) ${params.shares}株 (損益 ${
                    profitJpy >= 0 ? '+' : ''
                }¥${profitJpy.toLocaleString()})`,
                date: new Date().toISOString(),
                type: 'income',
                stockSymbol: target.symbol,
            });
        }

        const nextPortfolio: PortfolioData = {
            ...portfolio,
            heldStocks: nextHeld,
        };

        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, {
            portfolio: sanitizeForFirestore(nextPortfolio),
            invest_cash_balance: nextInvestCash,
            history: sanitizeForFirestore(nextHistory),
        });

        setPortfolio(nextPortfolio);
        setInvestCash(nextInvestCash);
        setHistory([...nextHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(nextPortfolio, false);

        return params.returnToWallet
            ? `✅ 「${target.name}」を売却し、¥${proceedsJpy.toLocaleString()} を投資待機資金へ戻しました`
            : `✅ 「${target.name}」の売却を記録しました`;
    };

    const handleTradeNew = async (params: {
        symbol: string;
        name: string;
        shares: number;
        avgPrice: number;
        dividend: number;
        account: string;
        sector: string;
        purchaseDate: string;
        exitPrice: number | null;
        memo: string;
        isTarget: boolean;
        strategyFloors: StrategyFloor[];
        isUS: boolean;
        deductFromWallet: boolean;
    }): Promise<string> => {
        if (!user) return '未ログインです';
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const newItem: StockItem = {
            id: generateStockId(params.symbol, 'held'),
            sheetTarget: 'held',
            type: params.isUS ? '米国株式' : '国内株式',
            symbol: params.symbol,
            isUS: params.isUS,
            currency: params.isUS ? 'USD' : 'JPY',
            name: params.name,
            account: params.account,
            shares: params.shares,
            sharesUnit: '株',
            avgPrice: params.avgPrice,
            priceUnit: params.isUS ? 'USD' : '円',
            dividend: params.dividend,
            isTarget: params.isTarget,
            memo: params.memo,
            probeLow: null,
            probeHigh: null,
            coreLow: null,
            coreHigh: null,
            strategyFloors: parseStrategyFloors(params.strategyFloors),
            sector: params.sector,
            purchaseDate: params.purchaseDate,
            exitPrice: params.exitPrice,
        };

        const costJpy = Math.round(params.shares * params.avgPrice * (params.isUS ? rate : 1));
        let nextInvestCash = investCash;
        const nextHistory = [...history];
        if (params.deductFromWallet) {
            nextInvestCash -= costJpy;
            nextHistory.push({
                amount: costJpy,
                category: '投資',
                memo: `[株新規] ${params.name} (${params.symbol}) ${params.shares}株`,
                date: new Date().toISOString(),
                type: 'transfer',
                stockSymbol: params.symbol,
            });
        }

        const nextPortfolio: PortfolioData = {
            ...portfolio,
            heldStocks: [...(portfolio.heldStocks || []), newItem],
        };

        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, {
            portfolio: sanitizeForFirestore(nextPortfolio),
            invest_cash_balance: nextInvestCash,
            history: sanitizeForFirestore(nextHistory),
        });

        setPortfolio(nextPortfolio);
        setInvestCash(nextInvestCash);
        setHistory([...nextHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(nextPortfolio, false);

        return `✅ 「${params.name}」を保有銘柄に追加しました`;
    };

    const handleRecordDividend = async (params: {
        stockSymbol?: string;
        stockName?: string;
        amountJpy: number;
        date: string;
        memo: string;
        distribution: DividendSettings;
    }): Promise<string> => {
        if (!user) return '未ログインです';
        const amt = Math.floor(params.amountJpy);
        let nextInvestCash = investCash;
        let nextDefenseFund = defenseFund;
        let nextTargetItem = targetItem ? { ...targetItem } : null;

        let investPart = amt;
        let poolPart = 0;
        let defensePart = 0;
        let isSplit = false;

        if (params.distribution.mode === 'split') {
            investPart = Math.floor(amt * (params.distribution.investRatio / 100));
            const rest = amt - investPart;
            isSplit = true;
            nextInvestCash += investPart;
            if (params.distribution.otherTarget === 'defense') {
                defensePart = rest;
                nextDefenseFund += rest;
            } else {
                poolPart = rest;
                if (!nextTargetItem) {
                    nextTargetItem = { name: 'プール金', targetAmount: 100000, currentAmount: rest };
                } else {
                    nextTargetItem.currentAmount += rest;
                }
            }
        } else {
            nextInvestCash += amt;
        }

        const recordDate = new Date(params.date);
        const now = new Date();
        recordDate.setHours(now.getHours(), now.getMinutes());

        const newRecord: Transaction = {
            amount: amt,
            category: '配当金',
            memo: params.memo,
            date: recordDate.toISOString(),
            type: 'income',
            stockSymbol: params.stockSymbol,
        };
        if (isSplit) {
            newRecord.isSplit = true;
            newRecord.investAmount = investPart;
            if (poolPart > 0) newRecord.poolAmount = poolPart;
            if (defensePart > 0) newRecord.defenseAmount = defensePart;
        }

        const nextHistory = [...history, newRecord];
        const updatePayload: Record<string, unknown> = {
            invest_cash_balance: nextInvestCash,
            defense_fund_balance: nextDefenseFund,
            history: sanitizeForFirestore(nextHistory),
        };
        if (isSplit && nextTargetItem) {
            updatePayload['settings.targetItem'] = sanitizeForFirestore(nextTargetItem);
            setTargetItem(nextTargetItem);
        }

        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, updatePayload);

        setInvestCash(nextInvestCash);
        setDefenseFund(nextDefenseFund);
        setHistory([...nextHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));

        return `💰 配当金 ¥${amt.toLocaleString()} を財布アプリに反映しました！`;
    };

    const handleSyncGas = async (
        sheets: StockSheetTarget[],
        mergeMode: SyncMergeMode,
        overrideConfig?: GasSyncConfig
    ): Promise<{ message: string }> => {
        if (!user) throw new Error('ログインが必要です');
        const cfg = overrideConfig || portfolio.gasConfig;
        if (!cfg?.webAppUrl || !cfg?.passphrase) {
            throw new Error('GASのURLと合言葉を設定してください');
        }

        const res = await fetch('/api/gas-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                webAppUrl: cfg.webAppUrl,
                passphrase: cfg.passphrase,
                sheets,
            }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
            throw new Error(data.error || 'スプレッドシートの読み込みに失敗しました');
        }

        const mergeList = (existing: StockItem[], incoming: StockItem[]): StockItem[] => {
            if (mergeMode === 'replace') return incoming;
            const byKey = new Map<string, StockItem>();
            const result: StockItem[] = [];
            existing.forEach((item) => {
                byKey.set(canonicalSymbolKey(item.symbol), item);
                result.push(item);
            });
            incoming.forEach((inc) => {
                const k = canonicalSymbolKey(inc.symbol);
                const old = byKey.get(k);
                if (old) {
                    const idx = result.findIndex((r) => r.id === old.id);
                    if (idx >= 0) {
                        result[idx] = { ...inc, id: old.id };
                    }
                } else {
                    result.push(inc);
                }
            });
            return result;
        };

        const nextPortfolio: PortfolioData = {
            ...portfolio,
            heldStocks: sheets.includes('held')
                ? mergeList(portfolio.heldStocks || [], data.held || [])
                : portfolio.heldStocks || [],
            watchStocks: sheets.includes('watch')
                ? mergeList(portfolio.watchStocks || [], data.watch || [])
                : portfolio.watchStocks || [],
            recommendedStocks: sheets.includes('recommended')
                ? mergeList(portfolio.recommendedStocks || [], data.recommended || [])
                : portfolio.recommendedStocks || [],
            gasConfig: {
                webAppUrl: cfg.webAppUrl,
                passphrase: cfg.passphrase,
                lastSyncedAt: data.syncedAt,
                lastPushedAt: cfg.lastPushedAt || portfolio.gasConfig?.lastPushedAt,
            },
        };

        await handleUpdatePortfolio(nextPortfolio);
        fetchBatchQuotes(nextPortfolio, true);

        const parts: string[] = [];
        if (sheets.includes('held')) parts.push(`保有 ${(data.held || []).length}件`);
        if (sheets.includes('watch')) parts.push(`検討 ${(data.watch || []).length}件`);
        if (sheets.includes('recommended')) parts.push(`おすすめ ${(data.recommended || []).length}件`);

        return {
            message: `取り込みが完了しました（${parts.join(' ／ ')}）。最新株価を自動で読み込みます！`,
        };
    };

    const handlePushGas = async (
        sheets: Array<'held' | 'watch'>,
        overrideConfig?: GasSyncConfig
    ): Promise<{ message: string }> => {
        if (!user) throw new Error('ログインが必要です');
        const cfg = overrideConfig || portfolio.gasConfig;
        if (!cfg?.webAppUrl || !cfg?.passphrase) {
            throw new Error('GASのURLと合言葉を設定してください');
        }

        const res = await fetch('/api/gas-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'write',
                webAppUrl: cfg.webAppUrl,
                passphrase: cfg.passphrase,
                sheets,
                heldStocks: sheets.includes('held') ? portfolio.heldStocks || [] : undefined,
                watchStocks: sheets.includes('watch') ? portfolio.watchStocks || [] : undefined,
            }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
            throw new Error(data.error || 'スプレッドシートへの書き込みに失敗しました');
        }

        const nextPortfolio: PortfolioData = {
            ...portfolio,
            gasConfig: {
                webAppUrl: cfg.webAppUrl,
                passphrase: cfg.passphrase,
                lastSyncedAt: cfg.lastSyncedAt || portfolio.gasConfig?.lastSyncedAt,
                lastPushedAt: data.pushedAt,
            },
        };
        await handleUpdatePortfolio(nextPortfolio);

        const parts: string[] = [];
        if (sheets.includes('held')) parts.push(`保有 ${data.written?.held ?? (portfolio.heldStocks || []).length}件`);
        if (sheets.includes('watch')) parts.push(`検討 ${data.written?.watch ?? (portfolio.watchStocks || []).length}件`);

        return {
            message: `スプレッドシートへ最新データを送信しました（${parts.join(' ／ ')}）！`,
        };
    };

    const escapeCsvCell = (value: string | number | undefined) => {
        const str = String(value ?? '');
        const safeStr = /^[=+\-@\t\r\n]/.test(str) ? `'${str}` : str;
        return `"${safeStr.replace(/"/g, '""')}"`;
    };

    const downloadCSV = () => {
        const allData = [...history, ...Object.values(archives).flat()];
        allData.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        let csv = 'Date,Category,Amount,Memo,Type\n';
        allData.forEach((i) => {
            const dateStr = new Date(i.date).toLocaleDateString();
            csv += `${escapeCsvCell(dateStr)},${escapeCsvCell(i.category)},${escapeCsvCell(i.amount)},${escapeCsvCell(
                i.memo
            )},${escapeCsvCell(i.type || 'expense')}\n`;
        });
        const blob = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `kakeibo_export.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const displayHistory = showAllHistory ? history : history.slice(0, 5);
    const currentCategories = isTacticsMode && appMode === 'technical' ? tacticsCategories : normalCategories;
    const mainCategories =
        isTacticsMode && appMode === 'technical'
            ? ['アンコントロール', 'コントロール', '臨時収入']
            : ['食費', '日用品', '趣味', '仕事', 'その他', '特別支出', '臨時収入'];
    const extraCategories = [
        '投資',
        '配当金',
        '貯金',
        '生活防衛へ',
        '生活防衛利用',
        '投資回収',
        '積立取崩',
        'プール金利用',
    ];
    const assetCategorySet = ['投資', '貯金', '配当金', '臨時収入', '生活防衛へ', '生活防衛利用', '投資回収', 'プール金利用'];
    const assetHistory = history
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => assetCategorySet.includes(item.category))
        .slice(0, 5);
    const cashAssetsTotal = defenseFund + investCash + (targetItem?.currentAmount || 0);
    const totalAssetsSummary = cashAssetsTotal + totalAssetInvestment;

    const renderHistoryRow = (item: (typeof history)[number], index: number) => {
        const isPlus =
            item.category === '臨時収入' ||
            item.category === '配当金' ||
            item.category === '投資回収' ||
            item.category === '積立取崩';
        return (
            <div
                key={index}
                className="flex items-start justify-between border-b border-gray-50 dark:border-gray-700 pb-3 last:border-0"
            >
                <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                        <span
                            className={`text-[8px] font-bold px-2 py-0.5 rounded-full uppercase ${
                                ['投資', '貯金', '臨時収入'].includes(item.category)
                                    ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900 dark:text-indigo-300'
                                    : ['配当金', '生活防衛へ', '生活防衛利用'].includes(item.category)
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300'
                                    : ['特別支出', 'コントロール', 'プール金利用'].includes(item.category)
                                    ? 'bg-pink-100 text-pink-600 dark:bg-pink-900 dark:text-pink-300'
                                    : item.category === '投資回収'
                                    ? 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                                    : item.category === '積立取崩'
                                    ? 'bg-indigo-50 text-indigo-400 dark:bg-indigo-900/50 dark:text-indigo-300'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                            }`}
                        >
                            {item.category}
                        </span>
                        <span className="text-[10px] text-gray-400 font-mono">
                            {new Date(item.date).toLocaleDateString()}
                        </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                        <span
                            className={`text-sm font-mono font-bold ${
                                isPlus ? 'text-green-500' : 'text-gray-700 dark:text-gray-200'
                            }`}
                        >
                            {isPlus ? '+' : ''}¥{item.amount.toLocaleString()}
                        </span>
                        {item.type === 'transfer' && (
                            <span className="text-[8px] text-indigo-400 bg-indigo-50 dark:bg-indigo-900/50 px-1 rounded">
                                振替
                            </span>
                        )}
                        {item.isSplit && (
                            <span className="text-[8px] text-amber-500 bg-amber-50 dark:bg-amber-900/50 px-1 rounded border border-amber-200 dark:border-amber-700">
                                按分済
                            </span>
                        )}
                    </div>
                    {item.memo && <p className="text-[10px] text-gray-400 mt-0.5">{item.memo}</p>}
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={() => startEdit(index)}
                        className="text-gray-300 hover:text-blue-500 transition-colors p-2"
                    >
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </button>
                    <button
                        onClick={() => deleteItem(index)}
                        className="text-gray-300 hover:text-red-400 transition-colors p-2"
                    >
                        <span className="text-[10px] font-bold">×</span>
                    </button>
                </div>
            </div>
        );
    };

    const monthlyBaseExpense =
        (livingBudgetMode === 'daily' ? dailyBudget * 30 : monthlyLivingBudget) + monthlySavingTarget;
    const defenseFundLine1 = monthlyBaseExpense * 3;
    const defenseFundLine2 = monthlyBaseExpense * 6;
    const defenseStatus =
        defenseFundLine2 > 0
            ? defenseFund >= defenseFundLine2
                ? 2
                : defenseFund >= defenseFundLine1
                ? 1
                : 0
            : 0;
    const defensePct = defenseFundLine2 > 0 ? Math.round((defenseFund / defenseFundLine2) * 100) : 0;

    const isTargetReached = targetItem && targetItem.targetAmount > 0 && targetItem.currentAmount >= targetItem.targetAmount;

    if (authLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 text-gray-500 font-mono">
                Loading App...
            </div>
        );
    }

    if (!user) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-white p-4">
                <div className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl max-w-sm w-full text-center border border-gray-100 dark:border-gray-700">
                    <div className="mb-6">
                        <h1 className="text-2xl font-bold tracking-tight mb-1">3つの財布</h1>
                        <p className="text-xs text-gray-400 font-mono tracking-widest uppercase">Financial Partner</p>
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">
                        ログインして家計簿・資産管理データを同期しましょう。
                    </p>
                    <button
                        onClick={handleLogin}
                        className="w-full flex items-center justify-center gap-3 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600 text-gray-700 dark:text-white py-3 px-4 rounded-xl transition-all shadow-sm font-bold text-sm mb-8"
                    >
                        <svg className="w-5 h-5" viewBox="0 0 24 24">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                        </svg>
                        Googleでログイン
                    </button>

                    <div className="text-left border-t border-gray-100 dark:border-gray-700 pt-6 mt-6">
                        <h3 className="text-xs font-bold text-gray-400 dark:text-gray-500 mb-3 tracking-widest uppercase">
                            First Time Guide
                        </h3>
                        <HelpGuide />
                    </div>
                </div>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 text-gray-500 font-mono">
                Loading Data...
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-gray-900 transition-colors duration-300 font-sans text-gray-800 dark:text-gray-100 pb-24">
            <div className="max-w-md md:max-w-4xl mx-auto p-4">
                {/* Header */}
                <div className="flex justify-between items-center mb-3 pt-1">
                    <div>
                        <h1
                            className={`text-xl font-bold tracking-tight ${
                                isUnlimitedArchive && appMode === 'technical'
                                    ? 'text-transparent bg-clip-text bg-gradient-to-r from-amber-500 to-pink-500 drop-shadow-sm'
                                    : 'dark:text-white'
                            }`}
                        >
                            3つの財布{' '}
                            {isUnlimitedArchive && appMode === 'technical' && (
                                <span className="text-lg text-amber-500 align-top">∞</span>
                            )}
                        </h1>
                        <div className="flex items-center gap-2 mt-1">
                            <p className="text-[10px] text-gray-400 dark:text-gray-500 font-mono tracking-widest uppercase">
                                Hi, {user.displayName?.split(' ')[0]}
                            </p>
                            {appMode === 'simple' ? (
                                <span className="text-[10px] bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-400 px-1.5 py-0.5 rounded font-bold uppercase">
                                    Simple Mode
                                </span>
                            ) : isTacticsMode ? (
                                <span className="text-[10px] bg-indigo-600 text-white px-1.5 py-0.5 rounded font-bold uppercase">
                                    Tactics Mode
                                </span>
                            ) : (
                                <span className="text-[10px] bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400 px-1.5 py-0.5 rounded font-bold uppercase">
                                    Technical Normal
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button
                            onClick={handleLogout}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-3 py-2 rounded-full shadow-sm hover:bg-gray-50 transition-all text-xs font-bold text-gray-500"
                        >
                            LOGOUT
                        </button>
                        <button
                            onClick={() => setIsHelpModalOpen(true)}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 w-8 h-8 rounded-full shadow-sm hover:bg-gray-50 transition-all flex items-center justify-center font-bold text-gray-500 text-xs"
                        >
                            ?
                        </button>
                        <button
                            onClick={() => {
                                setIsSettingMode(!isSettingMode);
                                if (!isSettingMode) setActiveView('kakeibo');
                            }}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-2 rounded-full shadow-sm hover:bg-gray-50 transition-all"
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="text-gray-600 dark:text-gray-300"
                            >
                                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                                <circle cx="12" cy="12" r="3" />
                            </svg>
                        </button>
                    </div>
                </div>

                {/* Modals */}
                {isHelpModalOpen && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700 max-h-[80vh] overflow-y-auto">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200 flex items-center gap-2">
                                    <span className="text-lg">📖</span> 使い方ガイド
                                </h3>
                                <button onClick={() => setIsHelpModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                                    ✕
                                </button>
                            </div>
                            <HelpGuide />
                        </div>
                    </div>
                )}

                {tacticsGuideType !== null && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700 max-h-[80vh] overflow-y-auto">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200 flex items-center gap-2">
                                    {tacticsGuideType === 'defense' ? (
                                        <>
                                            <span className="text-lg">🏰</span> 生活防衛資金
                                        </>
                                    ) : (
                                        <>
                                            <span className="text-lg">⚔️</span> Tactics Mode 定義
                                        </>
                                    )}
                                </h3>
                                <button onClick={() => setTacticsGuideType(null)} className="text-gray-400 hover:text-gray-600">
                                    ✕
                                </button>
                            </div>
                            <TacticsGuide type={tacticsGuideType} />
                        </div>
                    </div>
                )}

                {isRecoverModalOpen && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700">
                            <h3 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mb-4 flex items-center gap-2">
                                <span className="text-lg">♻️</span> 投資信託からの回収
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                                投資信託から投資待機資金へ資金を戻します。（個別株の売却は「📈 株管理」から行えます）
                                <br />
                                <span className="text-[10px] opacity-70">
                                    ※現在の投資信託残高: ¥{effectiveNisaTrustValue.toLocaleString()}
                                </span>
                            </p>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-[10px] text-gray-400 block mb-1">回収金額</label>
                                    <input
                                        type="number"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded text-sm font-mono"
                                        value={recoverAmount}
                                        onChange={(e) => setRecoverAmount(e.target.value)}
                                        placeholder="0"
                                    />
                                </div>
                                <div className="flex gap-2 mt-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                                    <button
                                        onClick={() => setIsRecoverModalOpen(false)}
                                        className="flex-1 py-2 text-xs font-bold text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg"
                                    >
                                        キャンセル
                                    </button>
                                    <button
                                        onClick={handleRecover}
                                        className="flex-1 py-2 text-xs font-bold text-white bg-indigo-600 rounded-lg shadow-lg"
                                    >
                                        回収実行
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {defenseModalMode !== null && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700">
                            <h3 className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mb-3 flex items-center gap-2">
                                <span className="text-lg">🏰</span>
                                {defenseModalMode === 'deposit' ? '生活防衛資金へ入金' : '生活防衛資金を取り崩す'}
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                                現在の残高: ¥{defenseFund.toLocaleString()}
                            </p>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-[10px] text-gray-400 block mb-1">金額</label>
                                    <input
                                        type="number"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded text-sm font-mono"
                                        value={defenseModalAmount}
                                        onChange={(e) => setDefenseModalAmount(e.target.value)}
                                        placeholder="0"
                                    />
                                </div>
                                <div>
                                    <label className="text-[10px] text-gray-400 block mb-1">メモ（任意）</label>
                                    <input
                                        type="text"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded text-xs"
                                        value={defenseModalMemo}
                                        onChange={(e) => setDefenseModalMemo(e.target.value)}
                                        placeholder="例: ボーナスから / 急な修理費"
                                    />
                                </div>
                                <div className="flex gap-2 mt-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                                    <button
                                        onClick={() => setDefenseModalMode(null)}
                                        className="flex-1 py-2 text-xs font-bold text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg"
                                    >
                                        キャンセル
                                    </button>
                                    <button
                                        onClick={handleDefenseModalSubmit}
                                        className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 rounded-lg shadow-lg"
                                    >
                                        実行する
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {isTrustModalOpen && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700">
                            <h3 className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mb-3 flex items-center gap-2">
                                <span className="text-lg">🌱</span> 投資信託（NISA）の評価額を更新
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
                                累計積立元本: ¥{nisaTrustCost.toLocaleString()}
                                <br />
                                証券口座に表示されている現在の評価額を入力できます（空欄にすると元本と同額に戻ります）。
                            </p>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-[10px] text-gray-400 block mb-1">現在の評価額（円）</label>
                                    <input
                                        type="number"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded text-sm font-mono"
                                        value={trustValueInput}
                                        onChange={(e) => setTrustValueInput(e.target.value)}
                                        placeholder={String(nisaTrustCost)}
                                    />
                                </div>
                                <div className="flex gap-2 mt-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                                    <button
                                        onClick={() => setIsTrustModalOpen(false)}
                                        className="flex-1 py-2 text-xs font-bold text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg"
                                    >
                                        キャンセル
                                    </button>
                                    <button
                                        onClick={handleSaveTrustValue}
                                        className="flex-1 py-2 text-xs font-bold text-white bg-indigo-600 rounded-lg shadow-lg"
                                    >
                                        保存する
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {isWithdrawModalOpen && targetItem && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-sm border border-gray-100 dark:border-gray-700">
                            <h3 className="text-sm font-bold text-pink-600 dark:text-pink-400 mb-4 flex items-center gap-2">
                                <span className="text-lg">💸</span> プール金の取り崩し
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                                「{targetItem.name}」から指定した金額を取り崩して特別費に充当します。
                                <br />
                                <span className="text-[10px] opacity-70">
                                    ※現在の積立額: ¥{targetItem.currentAmount.toLocaleString()}
                                </span>
                            </p>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-[10px] text-gray-400 block mb-1">取崩金額</label>
                                    <input
                                        type="number"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-700 rounded text-sm font-mono"
                                        value={withdrawAmount}
                                        onChange={(e) => setWithdrawAmount(e.target.value)}
                                        placeholder="0"
                                    />
                                </div>
                                <div className="flex gap-2 mt-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                                    <button
                                        onClick={() => setIsWithdrawModalOpen(false)}
                                        className="flex-1 py-2 text-xs font-bold text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg"
                                    >
                                        キャンセル
                                    </button>
                                    <button
                                        onClick={handlePartialWithdraw}
                                        className="flex-1 py-2 text-xs font-bold text-white bg-pink-500 rounded-lg shadow-lg"
                                    >
                                        実行
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {isEditModalOpen && (
                    <EditTransactionModal
                        editForm={editForm}
                        setEditForm={setEditForm}
                        currentCategories={currentCategories}
                        handleUpdateTransaction={handleUpdateTransaction}
                        setIsEditModalOpen={setIsEditModalOpen}
                    />
                )}

                {isSettingMode ? (
                    <SettingsModal
                        appMode={appMode}
                        setAppMode={setAppMode}
                        isTacticsMode={isTacticsMode}
                        setIsTacticsMode={setIsTacticsMode}
                        surplusAction={surplusAction}
                        setSurplusAction={setSurplusAction}
                        targetItem={targetItem}
                        setTargetItem={setTargetItem}
                        tempIncomeInvestRatio={tempIncomeInvestRatio}
                        setTempIncomeInvestRatio={setTempIncomeInvestRatio}
                        dividendSettings={dividendSettings}
                        setDividendSettings={setDividendSettings}
                        totalMonthlyIncome={totalMonthlyIncome}
                        setTotalMonthlyIncome={setTotalMonthlyIncome}
                        calculateBudgetDistribution={calculateBudgetDistribution}
                        livingBudgetMode={livingBudgetMode}
                        setLivingBudgetMode={setLivingBudgetMode}
                        dailyBudget={dailyBudget}
                        setDailyBudget={setDailyBudget}
                        monthlyLivingBudget={monthlyLivingBudget}
                        setMonthlyLivingBudget={setMonthlyLivingBudget}
                        payday={payday}
                        setPayday={setPayday}
                        monthlySavingTarget={monthlySavingTarget}
                        setMonthlySavingTarget={setMonthlySavingTarget}
                        monthlyDefenseTarget={monthlyDefenseTarget}
                        setMonthlyDefenseTarget={setMonthlyDefenseTarget}
                        monthlyInvestmentTarget={monthlyInvestmentTarget}
                        setMonthlyInvestmentTarget={setMonthlyInvestmentTarget}
                        tempResetValues={tempResetValues}
                        setTempResetValues={setTempResetValues}
                        nisaSettings={nisaSettings}
                        setNisaSettings={setNisaSettings}
                        subscriptions={subscriptions}
                        setSubscriptions={setSubscriptions}
                        theme={theme}
                        setTheme={setTheme}
                        isCsvMode={isCsvMode}
                        setIsCsvMode={setIsCsvMode}
                        isUnlimitedArchive={isUnlimitedArchive}
                        setIsUnlimitedArchive={setIsUnlimitedArchive}
                        secretCode={secretCode}
                        setSecretCode={setSecretCode}
                        downloadCSV={downloadCSV}
                        handleUpdateSettings={handleUpdateSettings}
                        setIsSettingMode={setIsSettingMode}
                        setTacticsGuideType={setTacticsGuideType}
                    />
                ) : activeView === 'finance' ? (
                    <FinanceView
                        portfolio={portfolio}
                        marketQuotes={marketQuotes}
                        usdJpy={usdJpy}
                        isFxFallback={isFxFallback}
                        quotesUpdatedAt={quotesUpdatedAt}
                        quotesLoading={quotesLoading}
                        investCash={investCash}
                        nisaReserved={nisaReserved}
                        availableForStock={availableForStock}
                        dividendSettings={dividendSettings}
                        onRefreshQuotes={(force) => fetchBatchQuotes(portfolio, Boolean(force))}
                        onUpdatePortfolio={handleUpdatePortfolio}
                        onTradeBuyExisting={handleTradeBuyExisting}
                        onTradeSell={handleTradeSell}
                        onTradeNew={handleTradeNew}
                        onRecordDividend={handleRecordDividend}
                        onSyncGas={handleSyncGas}
                        onPushGas={handlePushGas}
                    />
                ) : activeView === 'assets' ? (
                    <div className="space-y-5 animate-fade-in-up">
                        {/* 1. 総資産サマリーカード */}
                        <div className="bg-white dark:bg-gray-800 p-5 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                            <div className="flex items-center justify-between mb-1">
                                <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest">
                                    🏦 貯金・投資の合計資産
                                </p>
                                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full">
                                    資産ビュー
                                </span>
                            </div>
                            <p className="text-3xl font-mono font-bold text-gray-800 dark:text-white tracking-tight">
                                ¥{totalAssetsSummary.toLocaleString()}
                            </p>
                            <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 text-xs">
                                <div>
                                    <p className="text-[10px] text-gray-400 dark:text-gray-500">現金系（防衛・待機・プール）</p>
                                    <p className="text-sm font-mono font-bold text-gray-700 dark:text-gray-200 mt-0.5">
                                        ¥{cashAssetsTotal.toLocaleString()}
                                    </p>
                                </div>
                                <div className="pl-3 border-l border-gray-100 dark:border-gray-700">
                                    <p className="text-[10px] text-gray-400 dark:text-gray-500">運用資産（株・投信）</p>
                                    <p className="text-sm font-mono font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                                        ¥{totalAssetInvestment.toLocaleString()}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* 2. 投資カード（統合版） */}
                        <div className="bg-gradient-to-r from-indigo-600 to-violet-600 p-5 rounded-3xl shadow-lg text-white relative overflow-hidden">
                            <div className="absolute opacity-10 top-[-20px] left-[-20px] w-32 h-32 bg-white rounded-full blur-2xl" />
                            <div className="relative z-10">
                                <div className="flex items-center justify-between mb-2.5 opacity-90">
                                    <p className="text-[10px] font-bold uppercase tracking-widest">投資（待機・資産）</p>
                                    <button
                                        onClick={() => setActiveView('finance')}
                                        className="text-[10px] bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-full font-bold transition"
                                    >
                                        📈 株管理へ →
                                    </button>
                                </div>

                                <div className="flex divide-x divide-white/20">
                                    <div className="pr-3 flex-1">
                                        <p className="text-[9px] opacity-80 mb-0.5">投資待機資金</p>
                                        <p className="text-lg font-mono font-bold">¥{investCash.toLocaleString()}</p>
                                        <p className="text-[10px] text-amber-200 font-bold mt-0.5 tabular-nums">
                                            株に使える: ¥{availableForStock.toLocaleString()}
                                        </p>
                                        {nisaReserved > 0 && (
                                            <span className="inline-block mt-1 text-[9px] bg-black/25 px-1.5 py-0.5 rounded">
                                                NISA予約 ¥{nisaReserved.toLocaleString()}
                                            </span>
                                        )}
                                    </div>
                                    <div className="pl-3 flex-1">
                                        <div className="flex justify-between items-start">
                                            <p className="text-[9px] opacity-80 mb-0.5">投資 (資産合計)</p>
                                            <button
                                                onClick={() => setIsRecoverModalOpen(true)}
                                                className="bg-white/20 hover:bg-white hover:text-indigo-600 text-white rounded p-1 transition-colors shadow-sm"
                                                title="投資信託から回収"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>
                                            </button>
                                        </div>
                                        <p className="text-lg font-mono font-bold">
                                            ¥{totalAssetInvestment.toLocaleString()}
                                        </p>
                                        <p
                                            className={`text-[10px] font-bold mt-0.5 tabular-nums ${
                                                totalAssetProfit >= 0 ? 'text-emerald-200' : 'text-rose-200'
                                            }`}
                                        >
                                            損益: {totalAssetProfit >= 0 ? '+' : ''}¥{totalAssetProfit.toLocaleString()}
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-3 pt-2.5 border-t border-white/15 space-y-1.5 text-[10px]">
                                    <div
                                        onClick={() => setActiveView('finance')}
                                        className="flex justify-between items-center cursor-pointer hover:bg-white/10 rounded px-1.5 py-0.5 transition"
                                    >
                                        <span>📈 個別株（{portfolio.heldStocks.length}銘柄）</span>
                                        <span className="font-mono font-bold">
                                            ¥{stockSummary.valuation.toLocaleString()} (
                                            {stockSummary.profit >= 0 ? '+' : ''}¥{stockSummary.profit.toLocaleString()})
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center px-1.5 py-0.5">
                                        <span>🌱 投資信託 (NISA)</span>
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono font-bold">
                                                ¥{effectiveNisaTrustValue.toLocaleString()}
                                                <span className="opacity-75 font-normal ml-1">
                                                    (元本¥{nisaTrustCost.toLocaleString()})
                                                </span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setTrustValueInput(
                                                        nisaTrustValue !== null ? String(nisaTrustValue) : ''
                                                    );
                                                    setIsTrustModalOpen(true);
                                                }}
                                                className="bg-white/20 hover:bg-white/30 px-1.5 py-0.5 rounded text-[9px] font-bold"
                                                title="評価額を更新"
                                            >
                                                ✏️
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* 3. 生活防衛資金カード */}
                        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 p-4 rounded-3xl shadow-md text-white relative overflow-hidden">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <div className="flex items-center gap-2 mb-1">
                                        <p className="text-[11px] font-bold uppercase tracking-wider">🏰 生活防衛資金（守る現金）</p>
                                        {defenseStatus > 0 && (
                                            <span className="bg-white/20 px-2 py-0.5 rounded text-[10px] font-bold">
                                                {defenseStatus === 2 ? '🏰 盤石 (6ヶ月+)' : '🛡️ 安心 (3ヶ月+)'}
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setTacticsGuideType('defense')}
                                            className="bg-white/20 hover:bg-white/30 p-1 rounded-full transition"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                        </button>
                                    </div>
                                    <p className="text-2xl font-mono font-bold">¥{defenseFund.toLocaleString()}</p>
                                </div>

                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDefenseModalMode('deposit');
                                            setDefenseModalAmount('');
                                            setDefenseModalMemo('');
                                        }}
                                        className="px-3 py-2 rounded-xl bg-white text-emerald-700 font-bold text-xs shadow hover:bg-emerald-50 transition"
                                    >
                                        ＋ 入金
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDefenseModalMode('withdraw');
                                            setDefenseModalAmount('');
                                            setDefenseModalMemo('');
                                        }}
                                        className="px-3 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold text-xs border border-white/25 transition"
                                    >
                                        取り崩す
                                    </button>
                                </div>
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-white/15">
                                <div className="flex justify-between text-[10px] opacity-85 mb-1 font-mono">
                                    <span>Life Defense Fund (目標6ヶ月: ¥{defenseFundLine2.toLocaleString()})</span>
                                    <span>{defensePct}%</span>
                                </div>
                                <div className="w-full bg-black/20 rounded-full h-2 overflow-hidden relative">
                                    <div className="absolute top-0 bottom-0 w-0.5 bg-white/60 z-20" style={{ left: '50%' }} />
                                    <div
                                        className={`h-full rounded-full transition-all duration-700 ${
                                            defenseStatus === 2
                                                ? 'bg-lime-300'
                                                : defenseStatus === 1
                                                ? 'bg-yellow-300'
                                                : 'bg-white/70'
                                        }`}
                                        style={{ width: `${Math.min(defensePct, 100)}%` }}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 4. プール金（Target枠）カード */}
                        {appMode === 'technical' && targetItem && (surplusAction === 'target' || targetItem.currentAmount > 0) ? (
                            <div
                                className={`p-4 rounded-2xl shadow-sm text-white relative overflow-hidden transition-all duration-500 ${
                                    isTargetReached
                                        ? 'bg-gradient-to-r from-yellow-400 to-orange-500 ring-4 ring-yellow-200 dark:ring-yellow-900'
                                        : 'bg-gradient-to-r from-pink-500 to-rose-500'
                                }`}
                            >
                                <div className="absolute opacity-10 top-[-10px] right-[-10px] w-24 h-24 bg-white rounded-full blur-xl" />
                                <div className="relative z-10">
                                    <div className="flex justify-between items-center mb-1">
                                        <p className="text-[10px] font-bold uppercase tracking-widest opacity-90">
                                            {isTargetReached ? 'Goal Reached! 🎉' : '🎁 プール金 (欲しい物・不定期出費)'}
                                        </p>
                                        <span className="text-[10px] font-bold bg-white/20 px-2 py-0.5 rounded">
                                            {targetItem.targetAmount > 0
                                                ? Math.round((targetItem.currentAmount / targetItem.targetAmount) * 100)
                                                : 0}
                                            %
                                        </span>
                                    </div>
                                    <h3 className="text-lg font-bold mb-2">{targetItem.name}</h3>
                                    <div className="flex justify-between items-end text-xs font-mono mb-2">
                                        <span className="text-xl font-bold">
                                            ¥{targetItem.currentAmount.toLocaleString()}
                                        </span>
                                        <span className="opacity-70">/ ¥{targetItem.targetAmount.toLocaleString()}</span>
                                    </div>
                                    <div className="w-full bg-black/20 rounded-full h-2 overflow-hidden mb-2">
                                        <div
                                            className={`h-full bg-white transition-all duration-1000 ${
                                                isTargetReached ? 'animate-pulse' : ''
                                            }`}
                                            style={{
                                                width:
                                                    targetItem.targetAmount > 0
                                                        ? `${Math.min(
                                                              (targetItem.currentAmount / targetItem.targetAmount) * 100,
                                                              100
                                                          )}%`
                                                        : '100%',
                                            }}
                                        />
                                    </div>

                                    {targetItem.currentAmount > 0 ? (
                                        <div className="flex gap-2 mt-3">
                                            <button
                                                onClick={() => setIsWithdrawModalOpen(true)}
                                                className="flex-1 py-2 bg-white/20 hover:bg-white/30 text-white font-bold text-xs rounded-lg shadow-sm transition-colors backdrop-blur-sm border border-white/20"
                                            >
                                                💸 一部取崩
                                            </button>
                                            <button
                                                onClick={handlePurchaseTarget}
                                                className="flex-[2] py-2 bg-white text-orange-600 font-bold text-xs rounded-lg shadow-md hover:bg-gray-100 transition-transform active:scale-95"
                                            >
                                                🎁 GET! (全額)
                                            </button>
                                        </div>
                                    ) : (
                                        <p className="text-[9px] opacity-70 mt-1 text-right">
                                            余剰金・臨時収入・配当金から積立できます
                                        </p>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl shadow-sm border border-dashed border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                        🎁 プール金（目的別の積立枠）
                                    </p>
                                    <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                                        設定画面から目標（旅行・家電など）を作ると、余剰金をここに貯められます。
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsSettingMode(true)}
                                    className="shrink-0 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-xs font-bold text-gray-600 dark:text-gray-200 transition"
                                >
                                    ⚙️ 設定へ
                                </button>
                            </div>
                        )}

                        {/* 5. 資産関連の直近履歴 */}
                        <div className="bg-white dark:bg-gray-800 p-5 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                            <h3 className="text-[10px] font-bold text-gray-400 dark:text-gray-500 mb-4 uppercase tracking-widest">
                                資産・貯金・投資の履歴（直近5件）
                            </h3>
                            <div className="space-y-4">
                                {assetHistory.map(({ item, idx }) => renderHistoryRow(item, idx))}
                                {assetHistory.length === 0 && (
                                    <p className="text-center text-xs text-gray-300 py-4">
                                        まだ資産・投資に関する履歴はありません
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4 animate-fade-in-up">
                        {/* 1. 生活費・特別費の2カラムコンパクトカード */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-white dark:bg-gray-800 p-3.5 rounded-2xl shadow-sm border border-blue-50 dark:border-gray-700 relative overflow-hidden group">
                                <div className="absolute top-0 right-0 w-14 h-14 bg-blue-50 dark:bg-blue-900/20 rounded-bl-full -mr-4 -mt-4 transition-transform group-hover:scale-110" />
                                <div className="relative z-10 flex justify-between items-start">
                                    <p className="text-[10px] font-bold text-blue-400 dark:text-blue-300 mb-0.5 uppercase tracking-wider">
                                        {isTacticsMode && appMode === 'technical'
                                            ? '🛡️ アンコントロール'
                                            : '生活費残高'}
                                    </p>
                                    {isTacticsMode && appMode === 'technical' && (
                                        <button
                                            onClick={() => setTacticsGuideType('uncontrol')}
                                            className="text-blue-400 hover:text-blue-600 -mt-1 -mr-1 p-1"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                        </button>
                                    )}
                                </div>
                                <p className={`text-xl sm:text-2xl font-mono font-bold relative z-10 ${balance < 0 ? 'text-red-500' : 'text-gray-800 dark:text-white'}`}>
                                    ¥{balance.toLocaleString()}
                                </p>
                            </div>

                            <div className="bg-white dark:bg-gray-800 p-3.5 rounded-2xl shadow-sm border border-pink-50 dark:border-gray-700 relative overflow-hidden group">
                                <div className="absolute top-0 right-0 w-14 h-14 bg-pink-50 dark:bg-pink-900/20 rounded-bl-full -mr-4 -mt-4 transition-transform group-hover:scale-110" />
                                <div className="relative z-10 flex justify-between items-start">
                                    <p className="text-[10px] font-bold text-pink-400 dark:text-pink-300 mb-0.5 uppercase tracking-wider">
                                        {isTacticsMode && appMode === 'technical'
                                            ? '🎮 コントロール'
                                            : '特別費'}
                                    </p>
                                    {isTacticsMode && appMode === 'technical' && (
                                        <button
                                            onClick={() => setTacticsGuideType('control')}
                                            className="text-pink-400 hover:text-pink-600 -mt-1 -mr-1 p-1"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                        </button>
                                    )}
                                </div>
                                <p className={`text-xl sm:text-2xl font-mono font-bold relative z-10 ${savings < 0 ? 'text-red-500' : 'text-gray-800 dark:text-white'}`}>
                                    ¥{savings.toLocaleString()}
                                </p>
                            </div>
                        </div>

                        {/* 2. 入力フォーム（スクロールゼロで即入力） */}
                        <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-lg p-4 sm:p-5 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                            <div className="flex flex-wrap gap-1.5 mb-3 justify-center">
                                {[
                                    ...mainCategories,
                                    ...(showMoreCategories
                                        ? extraCategories
                                        : extraCategories.includes(category)
                                        ? [category]
                                        : []),
                                ].map((cat) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setCategory(cat)}
                                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all ${
                                            category === cat
                                                ? ['投資', '貯金', '臨時収入'].includes(cat)
                                                    ? 'bg-indigo-600 text-white shadow-md'
                                                    : cat === '配当金' || cat === '生活防衛へ' || cat === '生活防衛利用'
                                                    ? 'bg-emerald-600 text-white shadow-md'
                                                    : cat === '特別支出' || cat === 'コントロール' || cat === 'プール金利用'
                                                    ? 'bg-pink-500 text-white shadow-md'
                                                    : cat === '投資回収'
                                                    ? 'bg-gray-600 text-white'
                                                    : cat === '積立取崩'
                                                    ? 'bg-indigo-300 text-white'
                                                    : 'bg-blue-600 text-white shadow-md'
                                                : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600'
                                        }`}
                                    >
                                        {cat}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setShowMoreCategories(!showMoreCategories)}
                                    className="px-2.5 py-1.5 rounded-full text-[10px] font-bold border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                                >
                                    {showMoreCategories ? '▲ 閉じる' : '＋ その他'}
                                </button>
                            </div>

                            <div className="space-y-2.5">
                                <div className="flex gap-2">
                                    <div className="relative w-36 sm:w-44">
                                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold">
                                            ¥
                                        </span>
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            min={1}
                                            max={1000000000}
                                            placeholder="0"
                                            className="w-full pl-6 pr-3 py-3.5 bg-gray-50 dark:bg-gray-900 rounded-2xl text-xl font-mono font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-all text-center dark:text-white"
                                            value={expense}
                                            onChange={(e) => setExpense(e.target.value)}
                                        />
                                    </div>

                                    <div className="flex-1 flex flex-col gap-1.5">
                                        <input
                                            type="date"
                                            className="w-full p-1.5 bg-gray-50 dark:bg-gray-900 rounded-lg text-[10px] font-mono text-gray-500 dark:text-gray-400 outline-none text-center"
                                            value={inputDate}
                                            onChange={(e) => setInputDate(e.target.value)}
                                        />
                                        <button
                                            onClick={handlePayment}
                                            className={`h-full text-white rounded-xl font-bold text-sm shadow-lg active:scale-95 transition-all uppercase tracking-widest ${
                                                ['投資', '貯金', '臨時収入'].includes(category)
                                                    ? 'bg-indigo-600'
                                                    : ['配当金', '生活防衛へ', '生活防衛利用'].includes(category)
                                                    ? 'bg-emerald-600'
                                                    : ['特別支出', 'コントロール', 'プール金利用'].includes(category)
                                                    ? 'bg-pink-500'
                                                    : 'bg-blue-600'
                                            }`}
                                        >
                                            決定
                                        </button>
                                    </div>
                                </div>
                                <input
                                    type="text"
                                    maxLength={200}
                                    placeholder="メモを入力..."
                                    className="w-full p-2.5 bg-gray-50 dark:bg-gray-900 rounded-xl text-xs outline-none focus:bg-white dark:focus:bg-gray-700 transition-colors dark:text-white"
                                    value={memo}
                                    onChange={(e) => setMemo(e.target.value.slice(0, 200))}
                                />
                            </div>
                        </div>

                        {/* 3. スリム1行「貯金・投資のまとめ」バー */}
                        <button
                            type="button"
                            onClick={() => {
                                setActiveView('assets');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="w-full text-left bg-gradient-to-r from-slate-800 to-indigo-900 dark:from-gray-800 dark:to-indigo-950 text-white px-4 py-2.5 rounded-2xl shadow-sm flex items-center justify-between gap-2 hover:opacity-95 active:scale-[0.99] transition"
                        >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                                <span className="font-sans font-bold text-[10px] text-indigo-200 flex items-center gap-1">
                                    🏦 貯金・投資
                                </span>
                                <span>
                                    <span className="text-[10px] text-emerald-300 font-sans mr-1">防衛</span>
                                    <span className="font-bold">¥{defenseFund.toLocaleString()}</span>
                                </span>
                                <span>
                                    <span className="text-[10px] text-amber-200 font-sans mr-1">待機</span>
                                    <span className="font-bold">¥{investCash.toLocaleString()}</span>
                                    {nisaReserved > 0 && (
                                        <span className="ml-1 text-[9px] bg-white/15 px-1.5 py-0.5 rounded font-sans">
                                            株枠 ¥{availableForStock.toLocaleString()}
                                        </span>
                                    )}
                                </span>
                                <span>
                                    <span className="text-[10px] text-indigo-200 font-sans mr-1">資産</span>
                                    <span className="font-bold">¥{totalAssetInvestment.toLocaleString()}</span>
                                </span>
                            </div>
                            <span className="shrink-0 text-[10px] font-bold bg-white/15 px-2 py-1 rounded-full">
                                詳細 →
                            </span>
                        </button>

                        {/* 4. 直近の履歴・月次残高記録・今月の内訳 */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-5">
                                {/* 履歴 */}
                                <div className="bg-white dark:bg-gray-800 p-5 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                                    <h3 className="text-[10px] font-bold text-gray-400 dark:text-gray-500 mb-4 uppercase tracking-widest">
                                        直近の履歴
                                    </h3>
                                    <div className="space-y-4">
                                        {displayHistory.map((item, index) => renderHistoryRow(item, index))}
                                        {history.length === 0 && (
                                            <p className="text-center text-xs text-gray-300 py-4">履歴はありません</p>
                                        )}
                                    </div>

                                    {history.length > 5 && (
                                        <button
                                            onClick={() => setShowAllHistory(!showAllHistory)}
                                            className="w-full mt-4 py-2 text-xs font-bold text-blue-500 hover:bg-blue-50 dark:hover:bg-gray-700 rounded-lg transition-colors border border-dashed border-blue-200 dark:border-gray-600"
                                        >
                                            {showAllHistory ? 'Close' : 'Read More...'}
                                        </button>
                                    )}
                                </div>

                                {/* 月次残高記録の表示（無制限モード時） */}
                                {isUnlimitedArchive && monthlyBalances.length > 0 && (
                                    <div className="bg-white dark:bg-gray-800 p-5 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                                        <h3 className="text-[10px] font-bold text-gray-400 dark:text-gray-500 mb-4 uppercase tracking-widest flex items-center justify-between">
                                            <span>月次残高記録 (無制限モード)</span>
                                            <span className="bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-300 px-1.5 py-0.5 rounded text-[8px]">
                                                Saved
                                            </span>
                                        </h3>
                                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                            {monthlyBalances
                                                .slice()
                                                .reverse()
                                                .map((rec, i) => (
                                                    <div
                                                        key={i}
                                                        className="flex justify-between items-center text-xs p-2.5 bg-gray-50 dark:bg-gray-700/50 rounded-lg border border-gray-100 dark:border-gray-600/50"
                                                    >
                                                        <span className="font-mono text-gray-500 dark:text-gray-400 font-bold">
                                                            {rec.month}〜
                                                        </span>
                                                        <div className="flex gap-3 text-right">
                                                            <div className="flex flex-col">
                                                                <span className="text-[8px] text-blue-400">生活(アンコン)</span>
                                                                <span
                                                                    className={`font-mono font-bold ${
                                                                        rec.uncontrol < 0
                                                                            ? 'text-red-500'
                                                                            : 'text-blue-600 dark:text-blue-400'
                                                                    }`}
                                                                >
                                                                    ¥{rec.uncontrol.toLocaleString()}
                                                                </span>
                                                            </div>
                                                            <div className="flex flex-col pl-2 border-l border-gray-200 dark:border-gray-600">
                                                                <span className="text-[8px] text-pink-400">特別(コン)</span>
                                                                <span
                                                                    className={`font-mono font-bold ${
                                                                        rec.control < 0
                                                                            ? 'text-red-500'
                                                                            : 'text-pink-600 dark:text-pink-400'
                                                                    }`}
                                                                >
                                                                    ¥{rec.control.toLocaleString()}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div>
                                {chartData && chartData.labels && chartData.labels.length > 0 && (
                                    <div className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 h-full flex flex-col justify-center">
                                        <h3 className="text-[10px] font-bold text-gray-400 dark:text-gray-500 mb-6 uppercase tracking-widest text-center">
                                            今月の内訳（合計支出目安: ¥{totalSpent.toLocaleString()}）
                                        </h3>
                                        <div className="px-12 pb-4">
                                            <Pie
                                                data={chartData}
                                                options={{
                                                    plugins: {
                                                        legend: {
                                                            position: 'bottom',
                                                            labels: {
                                                                boxWidth: 8,
                                                                font: { size: 9 },
                                                                color: isDark ? '#a3b5c6' : '#566a7d',
                                                            },
                                                        },
                                                    },
                                                    elements: { arc: { borderWidth: 0 } },
                                                }}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* 下固定3タブバー */}
            {!isSettingMode && (
                <nav
                    aria-label="メインナビゲーション"
                    className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-700 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]"
                >
                    <div className="max-w-md md:max-w-4xl mx-auto grid grid-cols-3 gap-1 px-2 py-1.5">
                        {[
                            {
                                id: 'kakeibo' as const,
                                icon: '👛',
                                label: '家計簿',
                                activeClass: 'bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300',
                            },
                            {
                                id: 'assets' as const,
                                icon: '🏦',
                                label: '資産',
                                activeClass: 'bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-300',
                            },
                            {
                                id: 'finance' as const,
                                icon: '📈',
                                label: '株管理',
                                activeClass: 'bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300',
                            },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => {
                                    setActiveView(tab.id);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className={`relative py-2 px-2 rounded-2xl text-[11px] font-bold transition flex flex-col items-center justify-center gap-0.5 ${
                                    activeView === tab.id
                                        ? tab.activeClass
                                        : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                                }`}
                            >
                                <span className="text-base leading-none">{tab.icon}</span>
                                <span>{tab.label}</span>
                                {tab.id === 'finance' && financeHitCount > 0 && (
                                    <span className="absolute top-1 right-4 sm:right-8 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-black leading-tight">
                                        {financeHitCount}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </nav>
            )}
        </div>
    );
}
