"use client";
import React, { useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { db, auth } from '../lib/firebase';
import { doc, getDoc, updateDoc, setDoc, deleteField, runTransaction } from 'firebase/firestore';
import { signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged, User } from 'firebase/auth';
import { SettingsModal, ResetValuesState } from './components/SettingsModal';
import { BUTTON_SUB, Dialog, useToast } from './components/ui';
import { AmountDialog } from './components/AmountDialog';
import { EditTransactionModal } from './components/EditTransactionModal';
import { FinanceView } from './components/finance/FinanceView';
import { TradeModal, TradeModalState } from './components/finance/TradeAndDividendModals';
import { SyncMergeMode } from './components/finance/GasSyncPanel';
import { Icon, IconName } from './components/icons';
import { MonthlyBalances, SpendingBreakdown, SpendingItem } from './components/record/MonthlySections';
import { RecentRecords } from './components/record/RecentRecords';
import { RecordForm } from './components/record/RecordForm';
import { WalletPicker, WalletSummary } from './components/record/WalletPicker';
import { ReserveCard } from './components/wallets/ReserveCard';
import { WalletsView } from './components/wallets/WalletsView';
import {
    ReserveMove,
    WalletId,
    applyReserveMove,
    formatYen,
    previewReserveMove,
    recordActionLabel,
    reserveMonths,
    toDateInputValue,
    walletCategories,
    walletForSelection,
    walletLevel,
} from '@/lib/wallets';
import { getSystemDark, readStoredTheme, storeTheme, subscribeSystemDark } from '@/lib/theme';
import { getAuthJsonHeaders } from '@/lib/clientAuth';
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
    MAX_MONEY_JPY,
    MAX_STOCK_PRICE,
    MAX_STOCK_SHARES,
    buildEnrichedStock,
    calcFinanceNavBadgeCount,
    calculateNisaReservedAmount,
    canonicalSymbolKey,
    escapeCsvCell,
    formatCsvDate,
    generateStockId,
    mergeStrategyFloors,
    normalizePurchaseDate,
    normalizeSymbolInput,
    parseStrategyFloors,
    sanitizeForFirestore,
    sortHeldStocks,
} from '../lib/financeUtils';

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
                fetchedHolidays = Object.keys(data)
                    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
                    .slice(0, 2000);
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
    // month は前後の年にはみ出して渡される（1月の前月は -1、12月の翌月は 12）
    const lastDay = new Date(year, month + 1, 0).getDate();
    const date = new Date(year, month, Math.min(safePayday, lastDay));
    let guard = 0;
    while (isHolidayOrWeekend(date) && guard < 15) {
        date.setDate(date.getDate() - 1);
        guard += 1;
    }
    return date;
};

/** 次の給料日までの日数。給料日当日は、翌月の給料日まで数える */
const daysUntilPayday = (paydaySetting: number) => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let next = getActualPayday(now.getFullYear(), now.getMonth(), paydaySetting);
    if (next.getTime() <= today.getTime()) {
        next = getActualPayday(now.getFullYear(), now.getMonth() + 1, paydaySetting);
    }
    return Math.round((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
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

// 設定や記録画面から開く説明
const SPENDING_GUIDES = {
    uncontrol: {
        title: '義務（アンコントロール）',
        lead: '自分では金額も時期も決められない出費です。予算を超えても仕方のないお金と考えます。',
        color: 'bg-life-soft',
        examples: [
            ['医療費や薬代', '急な体調不良は時期を選べません。定期の通院も健康のために欠かせません。'],
            ['会費', '組織に属しているかぎり、必ずかかります。'],
            ['冠婚葬祭', '避けることができません。'],
            ['サブスクなど', '自動の引き落としや、暮らしを保つための出費です。'],
        ],
    },
    control: {
        title: '裁量（コントロール）',
        lead: '買うかどうかや金額を自分で決められる出費です。義務の出費が多かった月は、ここで調整します。',
        color: 'bg-free-soft',
        examples: [
            ['飲みもの', '今月買うか、来月まで待つかを選べます。'],
            ['家族や友人との外食', '行くかどうかを選べます。'],
            ['趣味のもの', '自分の意思で決められます。'],
            ['自分のおやつ', 'がまんすれば0円にできます。'],
        ],
    },
} as const;

const SpendingGuide = ({ type }: { type: keyof typeof SPENDING_GUIDES }) => {
    const guide = SPENDING_GUIDES[type];
    return (
        <section className={`rounded-[20px] p-4 ${guide.color}`}>
            <h4 className="font-bold">{guide.title}</h4>
            <p className="mt-1">{guide.lead}</p>
            <dl className="mt-3 space-y-2">
                {guide.examples.map(([name, description]) => (
                    <div key={name}>
                        <dt className="font-bold">{name}</dt>
                        <dd>{description}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
};

const DefenseFundContent = () => (
    <div className="space-y-3 text-sm leading-relaxed text-foreground">
        <p>病気やケガで働けなくなったときや、急な大きい出費に使う現金です。投資に回すお金とは分けて守ります。</p>
        <dl className="space-y-3">
            <div>
                <dt className="font-bold">3か月分で「安心」</dt>
                <dd>一時的な休職や転職のあいだも、焦らずに暮らせる目安です。</dd>
            </div>
            <div>
                <dt className="font-bold">6か月分で「盤石」</dt>
                <dd>長い療養や災害のときも、暮らしを大きく変えずに過ごせる目安です。</dd>
            </div>
        </dl>
        <p className="text-[13px] text-sub">1か月分は、生活費と特別費の毎月の予算を合わせた額です。</p>
    </div>
);

const TacticsGuide = ({ type }: { type: 'uncontrol' | 'control' | 'all' }) => (
    <div className="space-y-3 text-sm leading-relaxed">
        {type !== 'control' && <SpendingGuide type="uncontrol" />}
        {type !== 'uncontrol' && <SpendingGuide type="control" />}
    </div>
);

const HelpGuide = () => (
    <div className="text-sm text-foreground leading-relaxed space-y-5">
        <div>
            <h4 className="font-bold text-sm mb-2">
                3つの財布とは
            </h4>
            <p>お金を「使う目的」に合わせて3つに分け、残りを見ながら使う方法です。</p>
            <ul className="mt-2 space-y-1 list-disc list-inside pl-1">
                <li><span className="font-bold">生活費</span>：食費や日用品など、日々消えていくお金。</li>
                <li><span className="font-bold">特別費</span>：趣味や外食、旅行など、自由に使えるお金。</li>
                <li><span className="font-bold">投資</span>：株や投資信託と、それを買うための待機資金。</li>
            </ul>
            <p className="mt-2">
                <span className="font-bold">備え</span>（生活防衛資金）は、病気や失業など万が一のためのお金です。3つの財布とは別に守ります。
            </p>
        </div>
        <div>
            <h4 className="font-bold text-sm mb-2">使ったお金を記録する</h4>
            <p>使った財布を選び、金額とカテゴリを入れて、下の大きなボタンを押します。</p>
        </div>
        <div>
            <h4 className="font-bold text-sm mb-2">記録を直す・消す</h4>
            <p>「最近の記録」の行を押すと、内容の変更と削除ができます。</p>
        </div>
        <div>
            <h4 className="font-bold text-sm mb-2">株を記録する</h4>
            <p>記録画面で「投資」を選んで「買った」「売った」を押すか、画面下の「株」から登録します。投資の待機と資産額も自動で更新されます。</p>
        </div>
    </div>
);

export default function Home() {
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [activeView, setActiveView] = useState<'kakeibo' | 'assets' | 'finance'>('kakeibo');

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
    // 生活費の残高のもとになった予算（日額設定なら今日までの分、月額設定なら1か月分）
    const [livingAllowance, setLivingAllowance] = useState(0);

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
    const [pickedWallet, setPickedWallet] = useState<WalletId>('life');
    // 財布を切り替えて戻ったとき、前に選んでいたカテゴリに戻す
    const [lastCategories, setLastCategories] = useState<Partial<Record<WalletId, string>>>({});
    const [inputDate, setInputDate] = useState('');
    const [loading, setLoading] = useState(false);
    const [isSettingMode, setIsSettingMode] = useState(false);
    const [spending, setSpending] = useState<SpendingItem[]>([]);
    const [history, setHistory] = useState<Transaction[]>([]);
    const [archives, setArchives] = useState<Archives>({});
    const [isCsvMode, setIsCsvMode] = useState(false);
    const [isTacticsMode, setIsTacticsMode] = useState(false);
    const [isUnlimitedArchive, setIsUnlimitedArchive] = useState(false);
    const [secretCode, setSecretCode] = useState('');
    const [isMutating, setIsMutating] = useState(false);
    const mutatingRef = useRef(false);
    const prevUidRef = useRef<string | null>(null);

    const withMutationLock = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
        if (mutatingRef.current) return undefined;
        mutatingRef.current = true;
        setIsMutating(true);
        try {
            return await fn();
        } finally {
            mutatingRef.current = false;
            setIsMutating(false);
        }
    };

    const resetAllUserState = () => {
        setActiveView('kakeibo');
        setAppMode('simple');
        setTotalMonthlyIncome(0);
        setLivingBudgetMode('daily');
        setDailyBudget(1000);
        setMonthlyLivingBudget(30000);
        setPayday(25);
        setMonthlySavingTarget(0);
        setMonthlyDefenseTarget(0);
        setMonthlyInvestmentTarget(0);
        setLastProcessedPaydayState('');
        setSurplusAction('invest');
        setTargetItem(null);
        setTempIncomeInvestRatio(50);
        setDividendSettings(DEFAULT_DIVIDEND_SETTINGS);
        setBalance(0);
        setSavings(0);
        setDefenseFund(0);
        setInvestCash(0);
        setNisaTrustCost(0);
        setNisaTrustValue(null);
        setLivingAllowance(0);
        setNisaSettings({ enabled: false, amount: 0, day: 1, lastProcessedMonth: '' });
        setSubscriptions([]);
        setMonthlyBalances([]);
        setPortfolio(DEFAULT_PORTFOLIO);
        setMarketQuotes({});
        setUsdJpy(DEFAULT_USDJPY_FALLBACK);
        setIsFxFallback(false);
        setQuotesUpdatedAt('');
        setQuotesLoading(false);
        setExpense('');
        setMemo('');
        setCategory('食費');
        setPickedWallet('life');
        setLastCategories({});
        setInputDate(toDateInputValue(new Date()));
        setIsSettingMode(false);
        setSpending([]);
        setHistory([]);
        setArchives({});
        setIsCsvMode(false);
        setIsTacticsMode(false);
        setIsUnlimitedArchive(false);
        setSecretCode('');
        setIsEditModalOpen(false);
        setEditIndex(null);
        setEditForm({ amount: 0, category: '', memo: '', date: '' });
        setIsHelpModalOpen(false);
        setTacticsGuideType(null);
        setIsRecoverModalOpen(false);
        setRecoverAmount('');
        setIsWithdrawModalOpen(false);
        setWithdrawAmount('');
        setIsTrustModalOpen(false);
        setTrustValueInput('');
        setTradeModal({ open: false, mode: 'existing', selectedKey: '' });
        setTempResetValues({
            living: 0,
            special: 0,
            defenseFund: 0,
            investCash: 0,
            nisaTrustCost: 0,
            nisaTrustValueInput: '',
        });
    };

    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [editForm, setEditForm] = useState({ amount: 0, category: '', memo: '', date: '' });
    const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
    const [tacticsGuideType, setTacticsGuideType] = useState<'uncontrol' | 'control' | 'defense' | 'all' | null>(null);

    const [isRecoverModalOpen, setIsRecoverModalOpen] = useState(false);
    const [recoverAmount, setRecoverAmount] = useState('');
    const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
    const [withdrawAmount, setWithdrawAmount] = useState('');

    const [isTrustModalOpen, setIsTrustModalOpen] = useState(false);
    const [trustValueInput, setTrustValueInput] = useState('');

    const [theme, setTheme] = useState<ThemeOption>(readStoredTheme);
    const systemDark = useSyncExternalStore(subscribeSystemDark, getSystemDark, () => false);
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

    useEffect(() => {
        setInputDate(toDateInputValue(new Date()));
    }, []);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            const nextUid = currentUser?.uid ?? null;
            if (prevUidRef.current !== null && prevUidRef.current !== nextUid) {
                resetAllUserState();
            }
            if (!nextUid) {
                resetAllUserState();
            }
            prevUidRef.current = nextUid;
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
            prevUidRef.current = null;
            resetAllUserState();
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
            if (!auth.currentUser) return;
            const headers = await getAuthJsonHeaders();
            const res = await fetch('/api/stocks', {
                method: 'POST',
                headers,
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
                setPortfolio((prev) => ({
                    ...prev,
                    lastKnownUsdJpy: nextRate,
                    cachedStockValuationJpy: valuationSum,
                    cachedStockCostJpy: costSum,
                }));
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
                currentUnlimitedArchive = s.isUnlimitedArchive === true;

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
                resetAllUserState();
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
            const daysInCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
            let updatedSubs = currentSubs;
            if (currentAppMode === 'technical') {
                updatedSubs = currentSubs.map((sub) => {
                    const isDue = sub.lastPaidMonth !== currentMonthKey;
                    const effSubDay =
                        sub.payDay === ''
                            ? 1
                            : Math.min(Math.max(1, Math.min(31, Math.floor(Number(sub.payDay) || 1))), daysInCurrentMonth);
                    const isTime = sub.payDay === '' || todayDate >= effSubDay;
                    const subAmt = Math.floor(Number(sub.amount) || 0);
                    if (isDue && isTime && Number.isFinite(subAmt) && subAmt > 0 && subAmt <= MAX_MONEY_JPY) {
                        dataModified = true;
                        if (sub.category === '特別支出' || sub.category === 'コントロール') currentSavings -= subAmt;
                        else if (sub.category === '貯金') currentInvestCash -= subAmt;
                        rawHistory.push({
                            amount: subAmt,
                            category: sub.category,
                            memo: `[Sub] ${String(sub.name || '').slice(0, 50)}`,
                            date: now.toISOString(),
                            type: 'expense',
                        });
                        return { ...sub, lastPaidMonth: currentMonthKey };
                    }
                    return sub;
                });
            }

            // 3. NISA (月次処理)
            const nisaAmt = Math.floor(Number(currentNisa.amount) || 0);
            const effNisaDay = Math.min(
                Math.max(1, Math.min(31, Math.floor(Number(currentNisa.day) || 1))),
                daysInCurrentMonth
            );
            if (
                currentAppMode === 'technical' &&
                currentNisa.enabled &&
                Number.isFinite(nisaAmt) &&
                nisaAmt > 0 &&
                nisaAmt <= MAX_MONEY_JPY &&
                currentNisa.lastProcessedMonth !== currentMonthKey &&
                todayDate >= effNisaDay
            ) {
                dataModified = true;
                currentInvestCash -= nisaAmt;
                currentNisaTrustCost += nisaAmt;
                if (currentNisaTrustValue !== null) {
                    currentNisaTrustValue += nisaAmt;
                }
                currentInvestStock += nisaAmt;
                rawHistory.push({
                    amount: nisaAmt,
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

            let totalRegular = 0;

            rawHistory.forEach((item) => {
                if (item.type !== 'transfer') {
                    if (item.type !== 'income' && catTotals[item.category] !== undefined) {
                        catTotals[item.category] += item.amount;
                    }

                    if (!NON_REGULAR_CATEGORIES.includes(item.category)) {
                        if (item.type === 'income') {
                            totalRegular -= item.amount;
                        } else {
                            totalRegular += item.amount;
                        }
                    }
                }
            });

            let currentAllowance = currentMonthlyLiving;
            if (currentMode === 'daily') {
                const daysFromStart = Math.floor((now.getTime() - targetPayday.getTime()) / (1000 * 60 * 60 * 24)) + 1;
                currentAllowance = daysFromStart * currentBudget;
            }
            const currentBalance = currentAllowance - totalRegular;
            setLivingAllowance(currentAllowance);
            setBalance(currentBalance);

            setTempResetValues({
                living: currentBalance,
                special: currentSavings,
                defenseFund: currentDefenseFund,
                investCash: currentInvestCash,
                nisaTrustCost: currentNisaTrustCost,
                nisaTrustValueInput: currentNisaTrustValue !== null ? String(currentNisaTrustValue) : '',
            });

            setSpending(
                currentCategories
                    .filter(
                        (c) => catTotals[c] > 0 && !['臨時収入', '配当金', '投資回収', '積立取崩'].includes(c)
                    )
                    .map((c) => ({ category: c, amount: catTotals[c] }))
            );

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

    const [enrichedHeld, enrichedWatch] = useMemo(() => {
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const enrichList = (list: StockItem[] | undefined) =>
            (list || []).map((s) => {
                const norm = normalizeSymbolInput(s.symbol, s.type || s.currency);
                const q = norm.ticker ? marketQuotes[norm.ticker] : undefined;
                return buildEnrichedStock(s, q, rate);
            });
        return [sortHeldStocks(enrichList(portfolio.heldStocks)), enrichList(portfolio.watchStocks)];
    }, [portfolio.heldStocks, portfolio.watchStocks, marketQuotes, usdJpy]);

    // 株管理ナビゲーション用バッジ件数（保有株［買い増し対象］の到達件数 ＋ 購入検討の到達件数）
    const financeHitCount = useMemo(
        () => calcFinanceNavBadgeCount(enrichedHeld, enrichedWatch),
        [enrichedHeld, enrichedWatch]
    );

    // 記録画面から開く、株の売買の入力
    const [tradeModal, setTradeModal] = useState<TradeModalState>({ open: false, mode: 'existing', selectedKey: '' });
    const { toast, showToast } = useToast();
    const openStockTrade = (side: 'buy' | 'sell') => {
        if (side === 'sell' && enrichedHeld.length === 0) {
            showToast('売れる株がまだ登録されていません');
            return;
        }
        const hasStocks = enrichedHeld.length + enrichedWatch.length > 0;
        setTradeModal({
            open: true,
            mode: side === 'sell' ? 'sell' : hasStocks ? 'existing' : 'new',
            selectedKey: '',
        });
    };

    const ensurePayloadWithinLimit = (payload: Record<string, unknown>) => {
        const sizeBytes = new Blob([JSON.stringify(payload)]).size;
        if (sizeBytes > 980 * 1024) {
            throw new Error(
                '保存データ量が上限（1MB）に近づき保存できません。CSV出力のうえ古い履歴を整理してください。'
            );
        }
    };

    const handleUnlockUnlimited = async (unlockProof: string) => {
        if (!user) throw new Error('ログインが必要です');
        const docRef = doc(db, 'users', user.uid);
        await updateDoc(docRef, {
            'settings.isUnlimitedArchive': true,
            unlimitedUnlockProof: unlockProof,
        });
        // 検証済みの一時証明は保存後すぐに消去する
        await updateDoc(docRef, {
            unlimitedUnlockProof: deleteField(),
        }).catch(() => {});
        setIsUnlimitedArchive(true);
    };

    // --- 通常の支出・収入入力 ---
    const handlePayment = async () => {
        if (!user) return;
        const rawAmount = Number(expense);
        const amount = Math.floor(rawAmount);
        if (!Number.isFinite(rawAmount) || amount < 1 || amount > MAX_MONEY_JPY) {
            alert('有効な金額（1〜10億の整数）を入力してください');
            return;
        }
        const recordDate = new Date(inputDate);
        if (
            !inputDate ||
            isNaN(recordDate.getTime()) ||
            recordDate.getFullYear() < 2000 ||
            recordDate.getFullYear() > 2100
        ) {
            alert('有効な日付（2000〜2100年）を選択してください');
            return;
        }
        const cleanMemo = memo.trim().slice(0, 200);
        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                let nextTargetForUi: TargetItem | null = null;
                let shouldUpdateTargetUi = false;

                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const s = data.settings || {};

                    let newSavings = Number(data.savings_balance) || 0;
                    let newDefenseFund = Number(data.defense_fund_balance) || 0;
                    let newInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
                    let newInvestStock = Number(data.invest_stock_balance) || 0;
                    let newNisaTrustCost =
                        data.nisa_trust_cost !== undefined ? Number(data.nisa_trust_cost) || 0 : newInvestStock;
                    let newNisaTrustValue: number | null =
                        data.nisa_trust_value !== undefined && data.nisa_trust_value !== null
                            ? Number(data.nisa_trust_value)
                            : null;
                    const latestHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];
                    const latestAppMode: AppMode = s.appMode || 'simple';
                    const latestSurplus = (s.surplusAction || 'invest') === 'save' ? 'invest' : s.surplusAction || 'invest';
                    const latestTempRatio =
                        s.tempIncomeInvestRatio !== undefined ? Number(s.tempIncomeInvestRatio) : tempIncomeInvestRatio;
                    const latestDividendSettings: DividendSettings = s.dividendSettings
                        ? {
                              mode: s.dividendSettings.mode === 'split' ? 'split' : 'invest100',
                              investRatio: Number(s.dividendSettings.investRatio ?? 50),
                              otherTarget: s.dividendSettings.otherTarget === 'defense' ? 'defense' : 'target',
                          }
                        : dividendSettings;

                    let newTargetItem: TargetItem | null = s.targetItem ? { ...s.targetItem } : null;
                    let type: 'expense' | 'income' | 'transfer' = 'expense';
                    let isSplit = false;
                    let investAmt = amount;
                    let poolAmt = 0;
                    let defenseAmt = 0;
                    let memoSuffix = '';

                    if (category === '特別支出' || category === 'コントロール') {
                        newSavings -= amount;
                    } else if (category === 'プール金利用') {
                        if (!newTargetItem || amount > newTargetItem.currentAmount) {
                            throw new Error('取り置きの残高を超えています');
                        }
                        newTargetItem.currentAmount -= amount;
                    } else if (category === '貯金') {
                        newInvestCash -= amount;
                    } else if (category === '生活防衛へ') {
                        newDefenseFund += amount;
                        type = 'transfer';
                    } else if (category === '生活防衛利用') {
                        if (amount > newDefenseFund) {
                            throw new Error('備えの残高を超えています');
                        }
                        newDefenseFund -= amount;
                        type = 'expense';
                    } else if (category === '投資') {
                        newInvestCash -= amount;
                        newNisaTrustCost += amount;
                        if (newNisaTrustValue !== null) newNisaTrustValue += amount;
                        newInvestStock += amount;
                        type = 'transfer';
                    } else if (category === '配当金') {
                        if (latestDividendSettings.mode === 'split') {
                            investAmt = Math.floor(amount * (latestDividendSettings.investRatio / 100));
                            const rest = amount - investAmt;
                            isSplit = true;
                            newInvestCash += investAmt;
                            if (latestDividendSettings.otherTarget === 'defense') {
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
                        if (latestAppMode === 'technical' && newTargetItem && latestSurplus === 'target') {
                            investAmt = Math.floor(amount * (latestTempRatio / 100));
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

                    const updatePayload: Record<string, unknown> = {
                        history: sanitizeForFirestore([...latestHistory, newHistoryItem]),
                        savings_balance: newSavings,
                        defense_fund_balance: newDefenseFund,
                        invest_cash_balance: newInvestCash,
                        nisa_trust_cost: newNisaTrustCost,
                        nisa_trust_value: newNisaTrustValue,
                        invest_stock_balance: newInvestStock,
                    };

                    if ((isSplit || category === 'プール金利用') && newTargetItem) {
                        updatePayload['settings.targetItem'] = sanitizeForFirestore(newTargetItem);
                        nextTargetForUi = newTargetItem;
                        shouldUpdateTargetUi = true;
                    }

                    ensurePayloadWithinLimit(updatePayload);
                    tx.update(docRef, updatePayload);
                });

                if (shouldUpdateTargetUi) setTargetItem(nextTargetForUi);
                setExpense('');
                setMemo('');
                loadData();
            } catch (err) {
                const msg = err instanceof Error ? err.message : '';
                alert(
                    msg.includes('1MB') || msg.includes('残高を超えています')
                        ? msg
                        : '保存に失敗しました'
                );
            }
        });
    };

    const handleRecover = async () => {
        if (!user) return;
        const rawAmount = Number(recoverAmount);
        const amount = Math.floor(rawAmount);
        if (!Number.isFinite(rawAmount) || amount < 1 || amount > MAX_MONEY_JPY) {
            alert('有効な金額（1〜10億の整数）を入力してください');
            return;
        }

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const curInvestStock = Number(data.invest_stock_balance) || 0;
                    const curCost =
                        data.nisa_trust_cost !== undefined ? Number(data.nisa_trust_cost) || 0 : curInvestStock;
                    const curVal: number | null =
                        data.nisa_trust_value !== undefined && data.nisa_trust_value !== null
                            ? Number(data.nisa_trust_value)
                            : null;
                    const effectiveVal = curVal !== null ? curVal : curCost;
                    if (amount > effectiveVal) {
                        throw new Error('投資信託の残高を超えています');
                    }
                    const curInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
                    const curHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];

                    const newHistory = [
                        ...curHistory,
                        {
                            amount,
                            category: '投資回収',
                            memo: '投資信託から待機資金へ回収',
                            date: new Date().toISOString(),
                            type: 'income' as const,
                        },
                    ];

                    tx.update(docRef, {
                        nisa_trust_cost: Math.max(0, curCost - amount),
                        nisa_trust_value: curVal !== null ? Math.max(0, curVal - amount) : null,
                        invest_stock_balance: Math.max(0, curInvestStock - amount),
                        invest_cash_balance: curInvestCash + amount,
                        history: sanitizeForFirestore(newHistory),
                    });
                });

                setIsRecoverModalOpen(false);
                setRecoverAmount('');
                loadData();
            } catch (err) {
                alert(err instanceof Error && err.message.includes('残高') ? err.message : '回収処理に失敗しました');
            }
        });
    };

    // 画面が描き直されてから備えの位置まで動かす
    const showReserve = () =>
        requestAnimationFrame(() => document.getElementById('reserve')?.scrollIntoView({ block: 'center' }));

    const handleReserveMove = async (move: ReserveMove): Promise<boolean> => {
        if (!user) return false;
        const { canSubmit, message } = previewReserveMove(move, {
            reserve: defenseFund,
            investCash,
            monthlyExpense: monthlyBaseExpense,
        });
        if (!canSubmit) {
            alert(message || '有効な金額を入力してください');
            return false;
        }

        const result = await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                const isDeposit = move.mode === 'deposit';
                const isFromInvestCash = isDeposit && move.source === 'investCash';

                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const curReserve = Number(data.defense_fund_balance) || 0;
                    const curInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
                    const latestPreview = previewReserveMove(move, {
                        reserve: curReserve,
                        investCash: curInvestCash,
                        monthlyExpense: monthlyBaseExpense,
                    });
                    if (!latestPreview.canSubmit) {
                        throw new Error(latestPreview.message || '有効な金額を入力してください');
                    }
                    const next = applyReserveMove(move, { reserve: curReserve, investCash: curInvestCash });
                    const curHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];
                    const newRecord: Transaction = {
                        amount: move.amount,
                        category: isDeposit ? '生活防衛へ' : '生活防衛利用',
                        memo: move.memo.trim().slice(0, 200) || (isFromInvestCash ? '投資の待機から' : ''),
                        date: new Date().toISOString(),
                        type: isDeposit ? 'transfer' : 'expense',
                        ...(isFromInvestCash ? { fundedFrom: 'investCash' as const } : {}),
                    };

                    tx.update(docRef, {
                        defense_fund_balance: next.reserve,
                        ...(isFromInvestCash ? { invest_cash_balance: next.investCash } : {}),
                        history: sanitizeForFirestore([...curHistory, newRecord]),
                    });
                });

                await loadData();
                showReserve();
                return true;
            } catch (err) {
                alert(err instanceof Error && err.message.includes('残高') ? err.message : '備えの更新に失敗しました');
                return false;
            }
        });
        return result === true;
    };

    const handleSaveTrustValue = async () => {
        if (!user) return;
        const trimmed = trustValueInput.trim();
        let nextVal: number | null = null;
        if (trimmed !== '') {
            const num = Number(trimmed);
            if (!Number.isFinite(num) || num < 0 || num > MAX_MONEY_JPY) {
                alert('0〜10億の正しい金額を入力してください（空欄で元本と同額に戻ります）');
                return;
            }
            nextVal = Math.floor(num);
        }
        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                await runTransaction(db, async (tx) => {
                    tx.update(docRef, { nisa_trust_value: nextVal });
                });
                setNisaTrustValue(nextVal);
                setIsTrustModalOpen(false);
                loadData();
            } catch {
                alert('評価額の保存に失敗しました');
            }
        });
    };

    const handlePurchaseTarget = async () => {
        if (!user || !targetItem) return;

        const confirmPurchase = confirm(
            `取り置き「${targetItem.name}」の${targetItem.currentAmount.toLocaleString()}円を、全部使ったことにしますか？\n特別費の残高は減りません。`
        );
        if (!confirmPurchase) return;

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                let usedName = targetItem.name;
                let updatedTarget: TargetItem | null = null;

                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const curTarget: TargetItem | null = data.settings?.targetItem || null;
                    if (!curTarget || curTarget.currentAmount <= 0) {
                        throw new Error('取り置きの残高がありません');
                    }
                    usedName = curTarget.name;
                    const curHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];
                    const withdrawRecord: Transaction = {
                        amount: curTarget.currentAmount,
                        category: 'プール金利用',
                        memo: `プール金より: ${curTarget.name}`,
                        date: new Date().toISOString(),
                        type: 'expense',
                    };
                    updatedTarget = { ...curTarget, currentAmount: 0 };

                    tx.update(docRef, {
                        history: sanitizeForFirestore([...curHistory, withdrawRecord]),
                        'settings.targetItem': sanitizeForFirestore(updatedTarget),
                    });
                });

                if (updatedTarget) setTargetItem(updatedTarget);
                loadData();
                alert(`取り置き「${usedName}」を使った記録をつけました。`);
            } catch (err) {
                alert(err instanceof Error && err.message.includes('残高') ? err.message : '購入処理に失敗しました');
            }
        });
    };

    const handlePartialWithdraw = async () => {
        if (!user || !targetItem) return;
        const rawAmount = Number(withdrawAmount);
        const amount = Math.floor(rawAmount);

        if (!Number.isFinite(rawAmount) || amount < 1 || amount > MAX_MONEY_JPY) {
            alert('有効な金額（1〜10億の整数）を入力してください');
            return;
        }

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                let usedName = targetItem.name;
                let updatedTarget: TargetItem | null = null;

                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const curTarget: TargetItem | null = data.settings?.targetItem || null;
                    if (!curTarget || amount > curTarget.currentAmount) {
                        throw new Error('現在の積立額を超えています');
                    }
                    usedName = curTarget.name;
                    const curHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];
                    const withdrawRecord: Transaction = {
                        amount,
                        category: 'プール金利用',
                        memo: `プール金一部利用: ${curTarget.name}`,
                        date: new Date().toISOString(),
                        type: 'expense',
                    };
                    updatedTarget = { ...curTarget, currentAmount: curTarget.currentAmount - amount };

                    tx.update(docRef, {
                        history: sanitizeForFirestore([...curHistory, withdrawRecord]),
                        'settings.targetItem': sanitizeForFirestore(updatedTarget),
                    });
                });

                if (updatedTarget) setTargetItem(updatedTarget);
                setIsWithdrawModalOpen(false);
                setWithdrawAmount('');
                loadData();
                alert(`取り置き「${usedName}」から${amount.toLocaleString()}円を使った記録をつけました。`);
            } catch (err) {
                alert(err instanceof Error && err.message.includes('積立額') ? err.message : '取り崩し処理に失敗しました');
            }
        });
    };

    const handleUpdateSettings = async () => {
        if (!user) return;
        const confirmAdd = confirm(`設定を更新しますか？\n(残高リセット値も適用されます)`);
        if (!confirmAdd) return;

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                const clampBalance = (v: unknown, fallback: number, min = -MAX_MONEY_JPY) => {
                    const n = Number(v);
                    if (!Number.isFinite(n)) return fallback;
                    return Math.max(min, Math.min(MAX_MONEY_JPY, Math.floor(n)));
                };

                const safePayday = Math.max(1, Math.min(31, Math.floor(Number(payday) || 25)));
                const safeNisa = {
                    ...nisaSettings,
                    amount: Math.max(0, Math.min(100000000, Math.floor(Number(nisaSettings.amount) || 0))),
                    day: Math.max(1, Math.min(31, Math.floor(Number(nisaSettings.day) || 1))),
                };
                const safeRatio = Math.max(0, Math.min(100, Math.floor(Number(tempIncomeInvestRatio) || 0)));
                const safeDailyBudget = Math.max(0, Math.min(100000000, Math.floor(Number(dailyBudget) || 0)));
                const safeMonthlyLivingBudget = Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(monthlyLivingBudget) || 0)));
                const safeMonthlySavingTarget = Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(monthlySavingTarget) || 0)));
                const safeMonthlyDefenseTarget = Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(monthlyDefenseTarget) || 0)));
                const safeMonthlyInvestmentTarget = Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(monthlyInvestmentTarget) || 0)));
                const safeTargetItem = targetItem
                    ? {
                          name: String(targetItem.name || '').trim().slice(0, 50),
                          targetAmount: Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(targetItem.targetAmount) || 0))),
                          currentAmount: Math.max(0, Math.min(MAX_MONEY_JPY, Math.floor(Number(targetItem.currentAmount) || 0))),
                      }
                    : null;

                const safeResetLiving = clampBalance(tempResetValues.living, balance, -MAX_MONEY_JPY);
                const safeResetSpecial = clampBalance(tempResetValues.special, savings, -MAX_MONEY_JPY);
                const safeResetDefenseFund = clampBalance(tempResetValues.defenseFund, defenseFund, 0);
                const safeResetInvestCash = clampBalance(tempResetValues.investCash, investCash, -MAX_MONEY_JPY);
                const safeResetTrustCost = clampBalance(tempResetValues.nisaTrustCost, nisaTrustCost, 0);
                const trimmedTrustVal = tempResetValues.nisaTrustValueInput.trim();
                const safeResetTrustVal =
                    trimmedTrustVal === ''
                        ? null
                        : clampBalance(trimmedTrustVal, nisaTrustValue ?? 0, 0);

                const safeSubs = subscriptions.slice(0, 50);

                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = snap.data();
                    const latestSettings = data.settings || {};
                    const latestHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];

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
                        // サーバー経由で解放済みのフラグのみ維持する
                        isUnlimitedArchive: latestSettings.isUnlimitedArchive === true,
                        surplusAction: surplusAction === 'save' ? 'invest' : surplusAction,
                        targetItem: safeTargetItem,
                        lastProcessedPayday: latestSettings.lastProcessedPayday || lastProcessedPaydayState,
                    };

                    const diff = safeResetLiving - balance;
                    const updatePayload: Record<string, unknown> = {
                        settings: sanitizeForFirestore(newSettings),
                        subscriptions: sanitizeForFirestore(safeSubs),
                        savings_balance: safeResetSpecial,
                        defense_fund_balance: safeResetDefenseFund,
                        invest_cash_balance: safeResetInvestCash,
                        nisa_trust_cost: safeResetTrustCost,
                        nisa_trust_value: safeResetTrustVal,
                        invest_stock_balance: safeResetTrustCost,
                    };
                    if (diff !== 0) {
                        updatePayload.history = sanitizeForFirestore([
                            ...latestHistory,
                            {
                                amount: Math.abs(diff),
                                category: 'その他',
                                memo: '手動による残高調整',
                                date: new Date().toISOString(),
                                type: diff > 0 ? 'income' : 'expense',
                            },
                        ]);
                    }
                    ensurePayloadWithinLimit(updatePayload);
                    tx.update(docRef, updatePayload);
                });

                setIsSettingMode(false);
                loadData();
            } catch {
                alert('更新失敗');
            }
        });
    };

    const deleteItem = async (index: number) => {
        if (!user) return;
        const item = history[index];
        if (!item) return;
        const confirmMsg = item.stockSymbol
            ? 'この記録は株の売買・配当の履歴です。削除しても「株」画面の保有株数は自動では戻りません（待機資金などの残高のみ戻ります）。削除しますか？'
            : '削除しますか？';
        if (!confirm(confirmMsg)) return;
        setIsEditModalOpen(false);

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                await runTransaction(db, async (tx) => {
                    const snap = await tx.get(docRef);
                    if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const currentData = snap.data();
                    const currentSettings = currentData?.settings || {};
                    const currentTargetItem = currentSettings.targetItem ? { ...currentSettings.targetItem } : null;
                    const curHistory: Transaction[] = Array.isArray(currentData.history) ? currentData.history : [];

                    const targetIdx = curHistory.findIndex(
                        (h) =>
                            h.date === item.date &&
                            h.amount === item.amount &&
                            h.category === item.category &&
                            h.memo === item.memo
                    );
                    if (targetIdx < 0) {
                        throw new Error('対象の記録が見つかりませんでした（他の端末で変更された可能性があります）');
                    }
                    const targetItemRec = curHistory[targetIdx];

                    let ns = Number(currentData.savings_balance) || 0;
                    let ndf = Number(currentData.defense_fund_balance) || 0;
                    let nic = Number(currentData.invest_cash_balance ?? currentData.investment_balance) || 0;
                    let nis = Number(currentData.invest_stock_balance) || 0;
                    let ntc =
                        currentData.nisa_trust_cost !== undefined ? Number(currentData.nisa_trust_cost) || 0 : nis;
                    let ntv: number | null =
                        currentData.nisa_trust_value !== undefined && currentData.nisa_trust_value !== null
                            ? Number(currentData.nisa_trust_value)
                            : null;

                    if (targetItemRec.category === '特別支出' || targetItemRec.category === 'コントロール') ns += targetItemRec.amount;
                    else if (targetItemRec.category === 'プール金利用') {
                        if (currentTargetItem) currentTargetItem.currentAmount += targetItemRec.amount;
                    } else if (targetItemRec.category === '貯金') nic += targetItemRec.amount;
                    else if (targetItemRec.category === '生活防衛へ') {
                        ndf = Math.max(0, ndf - targetItemRec.amount);
                        if (targetItemRec.fundedFrom === 'investCash') nic += targetItemRec.amount;
                    } else if (targetItemRec.category === '生活防衛利用') ndf += targetItemRec.amount;
                    else if (targetItemRec.category === '投資') {
                        nic += targetItemRec.amount;
                        if (!targetItemRec.stockSymbol) {
                            ntc = Math.max(0, ntc - targetItemRec.amount);
                            if (ntv !== null) ntv = Math.max(0, ntv - targetItemRec.amount);
                            nis = Math.max(0, nis - targetItemRec.amount);
                        }
                    } else if (targetItemRec.category === '配当金' || targetItemRec.category === '臨時収入') {
                        if (targetItemRec.isSplit) {
                            nic -= targetItemRec.investAmount || 0;
                            if (currentTargetItem && targetItemRec.poolAmount) {
                                currentTargetItem.currentAmount = Math.max(
                                    0,
                                    currentTargetItem.currentAmount - targetItemRec.poolAmount
                                );
                            }
                            if (targetItemRec.defenseAmount) {
                                ndf = Math.max(0, ndf - targetItemRec.defenseAmount);
                            }
                        } else {
                            nic -= targetItemRec.amount;
                        }
                    } else if (targetItemRec.category === '投資回収') {
                        nic -= targetItemRec.amount;
                        if (!targetItemRec.stockSymbol) {
                            ntc += targetItemRec.amount;
                            if (ntv !== null) ntv += targetItemRec.amount;
                            nis += targetItemRec.amount;
                        }
                    } else if (targetItemRec.category === '積立取崩') {
                        ns -= targetItemRec.amount;
                    }

                    const newH = curHistory.filter((_, i) => i !== targetIdx);
                    const updatePayload: Record<string, unknown> = {
                        history: sanitizeForFirestore(newH),
                        savings_balance: ns,
                        defense_fund_balance: ndf,
                        invest_cash_balance: nic,
                        nisa_trust_cost: ntc,
                        nisa_trust_value: ntv,
                        invest_stock_balance: nis,
                    };
                    if (targetItemRec.isSplit || targetItemRec.category === 'プール金利用') {
                        updatePayload['settings.targetItem'] = sanitizeForFirestore(currentTargetItem);
                    }

                    tx.update(docRef, updatePayload);
                });
                loadData();
            } catch (err) {
                alert(err instanceof Error && err.message.includes('他の端末') ? err.message : '削除に失敗しました');
                loadData();
            }
        });
    };

    const startEdit = (index: number) => {
        const item = history[index];
        setEditIndex(index);
        setEditForm({
            amount: item.amount,
            category: item.category,
            memo: item.memo,
            // toISOString はUTCのため、朝9時前の記録が前日になってしまう
            date: toDateInputValue(new Date(item.date)),
        });
        setIsEditModalOpen(true);
    };

    const handleUpdateTransaction = async () => {
        if (editIndex === null || !user) return;

        const rawNewAmount = Number(editForm.amount);
        const newAmount = Math.floor(rawNewAmount);
        if (!Number.isFinite(rawNewAmount) || newAmount < 1 || newAmount > MAX_MONEY_JPY) {
            alert('有効な金額（1〜10億の整数）を入力してください');
            return;
        }

        const updateDate = new Date(editForm.date);
        if (
            !editForm.date ||
            isNaN(updateDate.getTime()) ||
            updateDate.getFullYear() < 2000 ||
            updateDate.getFullYear() > 2100
        ) {
            alert('有効な日付（2000〜2100年）を選択してください');
            return;
        }

        const allowedAllCategories = Array.from(new Set([...normalCategories, ...tacticsCategories]));
        if (!allowedAllCategories.includes(editForm.category)) {
            alert('無効なカテゴリです');
            return;
        }

        const oldItemSnapshot = history[editIndex];
        if (!oldItemSnapshot) return;

        const isStockCategory = (cat: string) => cat === '投資' || cat === '投資回収' || cat === '配当金';
        let keepsStockSymbol = Boolean(oldItemSnapshot.stockSymbol);
        if (oldItemSnapshot.stockSymbol && !isStockCategory(editForm.category)) {
            const ok = confirm('株の記録を通常のカテゴリに変更すると、株との紐づけが外れます。変更してよろしいですか？');
            if (!ok) return;
            keepsStockSymbol = false;
        }

        const cleanEditMemo = String(editForm.memo || '').trim().slice(0, 200);

        await withMutationLock(async () => {
            try {
                const docRef = doc(db, 'users', user.uid);
                await runTransaction(db, async (tx) => {
                    const docSnap = await tx.get(docRef);
                    if (!docSnap.exists()) throw new Error('ユーザーデータが見つかりません');
                    const data = docSnap.data();
                    const currentSettings = data?.settings || {};
                    let currentTargetItem: TargetItem | null = currentSettings.targetItem
                        ? { ...currentSettings.targetItem }
                        : null;
                    const curHistory: Transaction[] = Array.isArray(data.history) ? data.history : [];

                    const targetIdx = curHistory.findIndex(
                        (h) =>
                            h.date === oldItemSnapshot.date &&
                            h.amount === oldItemSnapshot.amount &&
                            h.category === oldItemSnapshot.category &&
                            h.memo === oldItemSnapshot.memo
                    );
                    if (targetIdx < 0) {
                        throw new Error('対象の記録が見つかりませんでした（他の端末で変更された可能性があります）');
                    }
                    const oldItem = curHistory[targetIdx];

                    let ns = Number(data.savings_balance) || 0;
                    let ndf = Number(data.defense_fund_balance) || 0;
                    let nic = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
                    let nis = Number(data.invest_stock_balance) || 0;
                    let ntc = data.nisa_trust_cost !== undefined ? Number(data.nisa_trust_cost) || 0 : nis;
                    let ntv: number | null =
                        data.nisa_trust_value !== undefined && data.nisa_trust_value !== null
                            ? Number(data.nisa_trust_value)
                            : null;

                    const latestAppMode: AppMode = currentSettings.appMode || 'simple';
                    const latestSurplus =
                        (currentSettings.surplusAction || 'invest') === 'save'
                            ? 'invest'
                            : currentSettings.surplusAction || 'invest';
                    const latestTempRatio =
                        currentSettings.tempIncomeInvestRatio !== undefined
                            ? Number(currentSettings.tempIncomeInvestRatio)
                            : tempIncomeInvestRatio;
                    const latestDividendSettings: DividendSettings = currentSettings.dividendSettings
                        ? {
                              mode: currentSettings.dividendSettings.mode === 'split' ? 'split' : 'invest100',
                              investRatio: Number(currentSettings.dividendSettings.investRatio ?? 50),
                              otherTarget: currentSettings.dividendSettings.otherTarget === 'defense' ? 'defense' : 'target',
                          }
                        : dividendSettings;

                    // 1. 旧トランザクションの巻き戻し
                    if (oldItem.category === '特別支出' || oldItem.category === 'コントロール') ns += oldItem.amount;
                    else if (oldItem.category === 'プール金利用') {
                        if (currentTargetItem) currentTargetItem.currentAmount += oldItem.amount;
                    } else if (oldItem.category === '貯金') nic += oldItem.amount;
                    else if (oldItem.category === '生活防衛へ') {
                        ndf = Math.max(0, ndf - oldItem.amount);
                        if (oldItem.fundedFrom === 'investCash') nic += oldItem.amount;
                    } else if (oldItem.category === '生活防衛利用') ndf += oldItem.amount;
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
                    const keepsInvestCashSource =
                        editForm.category === '生活防衛へ' && oldItem.fundedFrom === 'investCash';
                    let isNewSplit = false;
                    let newInvestAmt = newAmount;
                    let newPoolAmt = 0;
                    let newDefenseAmt = 0;

                    if (editForm.category === '特別支出' || editForm.category === 'コントロール') ns -= newAmount;
                    else if (editForm.category === 'プール金利用') {
                        if (!currentTargetItem || newAmount > currentTargetItem.currentAmount) {
                            throw new Error('取り置きの残高を超えています');
                        }
                        currentTargetItem.currentAmount -= newAmount;
                    } else if (editForm.category === '貯金') nic -= newAmount;
                    else if (editForm.category === '生活防衛へ') {
                        ndf += newAmount;
                        if (keepsInvestCashSource) nic -= newAmount;
                    } else if (editForm.category === '生活防衛利用') {
                        if (newAmount > ndf) {
                            throw new Error('備えの残高を超えています');
                        }
                        ndf -= newAmount;
                    } else if (editForm.category === '投資') {
                        nic -= newAmount;
                        if (!keepsStockSymbol) {
                            ntc += newAmount;
                            if (ntv !== null) ntv += newAmount;
                            nis += newAmount;
                        }
                    } else if (editForm.category === '配当金') {
                        if (latestDividendSettings.mode === 'split') {
                            newInvestAmt = Math.floor(newAmount * (latestDividendSettings.investRatio / 100));
                            const rest = newAmount - newInvestAmt;
                            isNewSplit = true;
                            nic += newInvestAmt;
                            if (latestDividendSettings.otherTarget === 'defense') {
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
                        if (latestAppMode === 'technical' && currentTargetItem && latestSurplus === 'target') {
                            newInvestAmt = Math.floor(newAmount * (latestTempRatio / 100));
                            newPoolAmt = newAmount - newInvestAmt;
                            isNewSplit = true;
                            nic += newInvestAmt;
                            currentTargetItem.currentAmount += newPoolAmt;
                        } else {
                            nic += newAmount;
                        }
                    } else if (editForm.category === '投資回収') {
                        nic += newAmount;
                        if (!keepsStockSymbol) {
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

                    const newHistory = [...curHistory];
                    const now = new Date();
                    updateDate.setHours(now.getHours(), now.getMinutes());

                    const updatedHistoryItem: Transaction = {
                        amount: newAmount,
                        category: editForm.category,
                        memo: cleanEditMemo,
                        date: updateDate.toISOString(),
                        type: newType,
                        ...(keepsStockSymbol && oldItem.stockSymbol ? { stockSymbol: oldItem.stockSymbol } : {}),
                        ...(keepsInvestCashSource ? { fundedFrom: 'investCash' as const } : {}),
                    };

                    if (isNewSplit) {
                        updatedHistoryItem.isSplit = true;
                        updatedHistoryItem.investAmount = newInvestAmt;
                        if (newPoolAmt > 0) updatedHistoryItem.poolAmount = newPoolAmt;
                        if (newDefenseAmt > 0) updatedHistoryItem.defenseAmount = newDefenseAmt;
                    }

                    newHistory[targetIdx] = updatedHistoryItem;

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

                    tx.update(docRef, updatePayload);
                });

                setIsEditModalOpen(false);
                setEditIndex(null);
                loadData();
            } catch (err) {
                const msg = err instanceof Error ? err.message : '';
                alert(msg.includes('残高') || msg.includes('他の端末') ? msg : '更新に失敗しました');
            }
        });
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
        const payload = {
            portfolio: sanitizeForFirestore(payloadPortfolio),
        };
        ensurePayloadWithinLimit(payload);
        await runTransaction(db, async (tx) => {
            tx.update(docRef, payload);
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
        if (
            !Number.isFinite(params.shares) ||
            params.shares <= 0 ||
            params.shares > MAX_STOCK_SHARES ||
            !Number.isFinite(params.price) ||
            params.price <= 0 ||
            params.price > MAX_STOCK_PRICE
        ) {
            throw new Error('株数または単価が有効な範囲を超えています');
        }
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const docRef = doc(db, 'users', user.uid);
        let finalPortfolio: PortfolioData = portfolio;
        let finalInvestCash = investCash;
        let finalHistory: Transaction[] = history;
        let finalBoughtName = '';
        let finalCostJpy = 0;

        await runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
            const data = snap.data();
            const curPortfolio: PortfolioData = data.portfolio || DEFAULT_PORTFOLIO;
            const txHeld = [...(curPortfolio.heldStocks || [])];
            let txWatch = [...(curPortfolio.watchStocks || [])];
            let txBoughtName = '';
            let txBoughtSymbol = '';
            let txIsUS = false;

            if (params.targetSheet === 'watch') {
                const w = txWatch.find((s) => s.id === params.stockId);
                if (!w) throw new Error('購入検討銘柄が見つかりません');
                txBoughtName = w.name;
                txBoughtSymbol = w.symbol;
                txIsUS = w.isUS;
                txWatch = txWatch.filter((s) => s.id !== params.stockId);

                const key = canonicalSymbolKey(w.symbol);
                const existingIdx = txHeld.findIndex((h) => canonicalSymbolKey(h.symbol) === key);
                if (existingIdx >= 0) {
                    const ex = txHeld[existingIdx];
                    const newShares = ex.shares + params.shares;
                    const newAvg =
                        Math.round(((ex.shares * ex.avgPrice + params.shares * params.price) / newShares) * 100) / 100;
                    txHeld[existingIdx] = {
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
                    txHeld.push({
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
                const idx = txHeld.findIndex((s) => s.id === params.stockId);
                if (idx < 0) throw new Error('保有銘柄が見つかりません');
                const ex = txHeld[idx];
                txBoughtName = ex.name;
                txBoughtSymbol = ex.symbol;
                txIsUS = ex.isUS;
                const newShares = ex.shares + params.shares;
                const newAvg =
                    Math.round(((ex.shares * ex.avgPrice + params.shares * params.price) / newShares) * 100) / 100;
                txHeld[idx] = {
                    ...ex,
                    shares: newShares,
                    avgPrice: newAvg,
                    purchaseDate: params.purchaseDate || ex.purchaseDate,
                };
            }

            const txCostJpy = Math.round(params.shares * params.price * (txIsUS ? rate : 1));
            if (!Number.isFinite(txCostJpy) || txCostJpy <= 0 || txCostJpy > MAX_MONEY_JPY) {
                throw new Error('取引合計金額が上限（10億円）を超えています');
            }
            let txInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
            const txHistory: Transaction[] = Array.isArray(data.history) ? [...data.history] : [];
            if (params.deductFromWallet) {
                txInvestCash -= txCostJpy;
                txHistory.push({
                    amount: txCostJpy,
                    category: '投資',
                    memo: `[株購入] ${txBoughtName} (${txBoughtSymbol}) ${params.shares}株`,
                    date: new Date().toISOString(),
                    type: 'transfer',
                    stockSymbol: txBoughtSymbol,
                });
            }

            const nextPortfolio: PortfolioData = {
                ...curPortfolio,
                heldStocks: txHeld,
                watchStocks: txWatch,
            };
            const updatePayload = {
                portfolio: sanitizeForFirestore(nextPortfolio),
                invest_cash_balance: txInvestCash,
                history: sanitizeForFirestore(txHistory),
            };
            ensurePayloadWithinLimit(updatePayload);
            tx.update(docRef, updatePayload);

            finalPortfolio = nextPortfolio;
            finalInvestCash = txInvestCash;
            finalHistory = txHistory;
            finalBoughtName = txBoughtName;
            finalCostJpy = txCostJpy;
        });

        setPortfolio(finalPortfolio);
        setInvestCash(finalInvestCash);
        setHistory([...finalHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(finalPortfolio, false);

        return params.deductFromWallet
            ? `「${finalBoughtName}」を買った記録をつけました。待機から ¥${finalCostJpy.toLocaleString()} を支払いました`
            : `「${finalBoughtName}」を保有に追加しました`;
    };

    const handleTradeSell = async (params: {
        stockId: string;
        shares: number;
        price: number;
        returnToWallet: boolean;
    }): Promise<string> => {
        if (!user) return '未ログインです';
        if (
            !Number.isFinite(params.shares) ||
            params.shares <= 0 ||
            params.shares > MAX_STOCK_SHARES ||
            !Number.isFinite(params.price) ||
            params.price <= 0 ||
            params.price > MAX_STOCK_PRICE
        ) {
            throw new Error('株数または単価が有効な範囲を超えています');
        }
        const rate = usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK;
        const docRef = doc(db, 'users', user.uid);
        let finalPortfolio: PortfolioData = portfolio;
        let finalInvestCash = investCash;
        let finalHistory: Transaction[] = history;
        let finalTargetName = '';
        let finalProceedsJpy = 0;

        await runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
            const data = snap.data();
            const curPortfolio: PortfolioData = data.portfolio || DEFAULT_PORTFOLIO;
            const target = (curPortfolio.heldStocks || []).find((s) => s.id === params.stockId);
            if (!target) throw new Error('保有銘柄が見つかりません');
            if (params.shares > target.shares) throw new Error('売却株数が保有株数を超えています');

            const remaining = target.shares - params.shares;
            const nextHeld =
                remaining <= 0
                    ? (curPortfolio.heldStocks || []).filter((s) => s.id !== params.stockId)
                    : (curPortfolio.heldStocks || []).map((s) =>
                          s.id === params.stockId ? { ...s, shares: remaining } : s
                      );

            const fx = target.isUS ? rate : 1;
            const proceedsJpy = Math.round(params.shares * params.price * fx);
            if (!Number.isFinite(proceedsJpy) || proceedsJpy <= 0 || proceedsJpy > MAX_MONEY_JPY) {
                throw new Error('取引合計金額が上限（10億円）を超えています');
            }
            const profitJpy = Math.round((params.price - target.avgPrice) * params.shares * fx);

            let txInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
            const txHistory: Transaction[] = Array.isArray(data.history) ? [...data.history] : [];
            if (params.returnToWallet) {
                txInvestCash += proceedsJpy;
                txHistory.push({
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
                ...curPortfolio,
                heldStocks: nextHeld,
            };

            const updatePayload = {
                portfolio: sanitizeForFirestore(nextPortfolio),
                invest_cash_balance: txInvestCash,
                history: sanitizeForFirestore(txHistory),
            };
            ensurePayloadWithinLimit(updatePayload);
            tx.update(docRef, updatePayload);

            finalPortfolio = nextPortfolio;
            finalInvestCash = txInvestCash;
            finalHistory = txHistory;
            finalTargetName = target.name;
            finalProceedsJpy = proceedsJpy;
        });

        setPortfolio(finalPortfolio);
        setInvestCash(finalInvestCash);
        setHistory([...finalHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(finalPortfolio, false);

        return params.returnToWallet
            ? `「${finalTargetName}」を売った記録をつけました。¥${finalProceedsJpy.toLocaleString()} を待機に戻しました`
            : `「${finalTargetName}」を売った記録をつけました`;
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
        if (
            !Number.isFinite(params.shares) ||
            params.shares <= 0 ||
            params.shares > MAX_STOCK_SHARES ||
            !Number.isFinite(params.avgPrice) ||
            params.avgPrice <= 0 ||
            params.avgPrice > MAX_STOCK_PRICE
        ) {
            throw new Error('株数または取得単価が有効な範囲を超えています');
        }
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
        if (!Number.isFinite(costJpy) || costJpy <= 0 || costJpy > MAX_MONEY_JPY) {
            throw new Error('取引合計金額が上限（10億円）を超えています');
        }

        const docRef = doc(db, 'users', user.uid);
        let finalPortfolio: PortfolioData = portfolio;
        let finalInvestCash = investCash;
        let finalHistory: Transaction[] = history;

        await runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
            const data = snap.data();
            const curPortfolio: PortfolioData = data.portfolio || DEFAULT_PORTFOLIO;
            const dup = (curPortfolio.heldStocks || []).some(
                (s) => canonicalSymbolKey(s.symbol) === canonicalSymbolKey(params.symbol)
            );
            if (dup) {
                throw new Error('この銘柄はすでに保有銘柄に登録されています。買い増しは「買った」から記録してください。');
            }

            let txInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
            const txHistory: Transaction[] = Array.isArray(data.history) ? [...data.history] : [];
            if (params.deductFromWallet) {
                txInvestCash -= costJpy;
                txHistory.push({
                    amount: costJpy,
                    category: '投資',
                    memo: `[株新規] ${params.name} (${params.symbol}) ${params.shares}株`,
                    date: new Date().toISOString(),
                    type: 'transfer',
                    stockSymbol: params.symbol,
                });
            }

            const nextPortfolio: PortfolioData = {
                ...curPortfolio,
                heldStocks: [...(curPortfolio.heldStocks || []), newItem],
            };
            const updatePayload = {
                portfolio: sanitizeForFirestore(nextPortfolio),
                invest_cash_balance: txInvestCash,
                history: sanitizeForFirestore(txHistory),
            };
            ensurePayloadWithinLimit(updatePayload);
            tx.update(docRef, updatePayload);

            finalPortfolio = nextPortfolio;
            finalInvestCash = txInvestCash;
            finalHistory = txHistory;
        });

        setPortfolio(finalPortfolio);
        setInvestCash(finalInvestCash);
        setHistory([...finalHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        fetchBatchQuotes(finalPortfolio, false);

        return `「${params.name}」を保有に追加しました`;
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
        if (!Number.isFinite(params.amountJpy) || params.amountJpy <= 0 || params.amountJpy > MAX_MONEY_JPY) {
            throw new Error('配当金額は1〜10億円の範囲で入力してください');
        }
        const amt = Math.floor(params.amountJpy);
        const docRef = doc(db, 'users', user.uid);
        let finalInvestCash = investCash;
        let finalDefenseFund = defenseFund;
        let finalHistory: Transaction[] = history;
        let updatedTargetUi: TargetItem | null = null;
        let shouldUpdateTargetUi = false;

        await runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            if (!snap.exists()) throw new Error('ユーザーデータが見つかりません');
            const data = snap.data();
            let txInvestCash = Number(data.invest_cash_balance ?? data.investment_balance) || 0;
            let txDefenseFund = Number(data.defense_fund_balance) || 0;
            let txTargetItem: TargetItem | null = data.settings?.targetItem ? { ...data.settings.targetItem } : null;
            const txHistory: Transaction[] = Array.isArray(data.history) ? [...data.history] : [];

            let investPart = amt;
            let poolPart = 0;
            let defensePart = 0;
            let isSplit = false;

            if (params.distribution.mode === 'split') {
                investPart = Math.floor(amt * (params.distribution.investRatio / 100));
                const rest = amt - investPart;
                isSplit = true;
                txInvestCash += investPart;
                if (params.distribution.otherTarget === 'defense') {
                    defensePart = rest;
                    txDefenseFund += rest;
                } else {
                    poolPart = rest;
                    if (!txTargetItem) {
                        txTargetItem = { name: 'プール金', targetAmount: 100000, currentAmount: rest };
                    } else {
                        txTargetItem.currentAmount += rest;
                    }
                }
            } else {
                txInvestCash += amt;
            }

            const recordDate = new Date(params.date);
            const now = new Date();
            recordDate.setHours(now.getHours(), now.getMinutes());

            const newRecord: Transaction = {
                amount: amt,
                category: '配当金',
                memo: params.memo.trim().slice(0, 200),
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

            const nextHistory = [...txHistory, newRecord];
            const updatePayload: Record<string, unknown> = {
                invest_cash_balance: txInvestCash,
                defense_fund_balance: txDefenseFund,
                history: sanitizeForFirestore(nextHistory),
            };
            if (isSplit && txTargetItem) {
                updatePayload['settings.targetItem'] = sanitizeForFirestore(txTargetItem);
                updatedTargetUi = txTargetItem;
                shouldUpdateTargetUi = true;
            }

            ensurePayloadWithinLimit(updatePayload);
            tx.update(docRef, updatePayload);

            finalInvestCash = txInvestCash;
            finalDefenseFund = txDefenseFund;
            finalHistory = nextHistory;
        });

        if (shouldUpdateTargetUi) setTargetItem(updatedTargetUi);
        setInvestCash(finalInvestCash);
        setDefenseFund(finalDefenseFund);
        setHistory([...finalHistory].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));

        return `配当金 ¥${amt.toLocaleString()} を記録しました`;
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

        const headers = await getAuthJsonHeaders();
        const res = await fetch('/api/gas-sync', {
            method: 'POST',
            headers,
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
            message: `取り込みが完了しました（${parts.join(' ／ ')}）。最新の株価を読み込みます。`,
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

        if (sheets.includes('held') && (portfolio.heldStocks || []).length === 0) {
            throw new Error('保有銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信できません。');
        }
        if (sheets.includes('watch') && (portfolio.watchStocks || []).length === 0) {
            throw new Error('検討銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信できません。');
        }

        const headers = await getAuthJsonHeaders();
        const res = await fetch('/api/gas-sync', {
            method: 'POST',
            headers,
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

    const downloadCSV = () => {
        const allData = [...history, ...Object.values(archives).flat()];
        allData.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        let csv = 'Date,Category,Amount,Memo,Type\n';
        allData.forEach((i) => {
            const dateStr = formatCsvDate(i.date);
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

    const currentCategories = isTacticsMode && appMode === 'technical' ? tacticsCategories : normalCategories;
    const monthlyLiving = livingBudgetMode === 'daily' ? dailyBudget * 30 : monthlyLivingBudget;
    const monthlyBaseExpense = monthlyLiving + monthlySavingTarget;
    // 給料日に余りが移る先（loadData の addToSurplusDestination と同じ条件）
    const surplusDestination =
        appMode === 'technical' && surplusAction === 'defense'
            ? '備え'
            : appMode === 'technical' && surplusAction === 'target' && targetItem
            ? '取り置き'
            : '投資の待機';
    const freeSpent = history
        .filter((item) => item.category === '特別支出' || item.category === 'コントロール')
        .reduce((sum, item) => sum + item.amount, 0);

    const isTactics = isTacticsMode && appMode === 'technical';
    const categoriesOf = (wallet: WalletId) =>
        walletCategories(wallet, { isTactics, hasPool: targetItem !== null });
    const selectedWallet = walletForSelection(pickedWallet, categoriesOf(pickedWallet), category);
    const selectCategory = (cat: string, wallet: WalletId = selectedWallet) => {
        setPickedWallet(wallet);
        setCategory(cat);
        setLastCategories((prev) => ({ ...prev, [wallet]: cat }));
    };
    const selectWallet = (wallet: WalletId) => {
        const options = categoriesOf(wallet);
        const last = lastCategories[wallet];
        selectCategory(last && options.includes(last) ? last : options[0], wallet);
    };
    const walletSummaries: WalletSummary[] = [
        {
            id: 'life',
            amount: balance,
            level: walletLevel(balance, livingAllowance),
            details: [
                { label: livingBudgetMode === 'daily' ? '今日までの予算' : '今月の予算', amount: livingAllowance },
            ],
        },
        {
            id: 'free',
            amount: savings,
            level: walletLevel(savings, monthlySavingTarget),
            details: [
                ...(monthlySavingTarget > 0 ? [{ label: '今月の予算', amount: monthlySavingTarget }] : []),
                ...(targetItem ? [{ label: '取り置き', amount: targetItem.currentAmount }] : []),
            ],
        },
        {
            id: 'invest',
            amount: investCash + totalAssetInvestment,
            level: walletLevel(investCash + totalAssetInvestment, 0),
            details: [
                { label: '株', amount: stockSummary.valuation },
                { label: '投資信託', amount: effectiveNisaTrustValue },
                { label: '待機', amount: investCash },
            ],
        },
    ];
    const reserveInMonths = reserveMonths(defenseFund, monthlyBaseExpense);

    if (authLoading) {
        return (
            <div role="status" className="min-h-screen flex items-center justify-center bg-background text-sm text-sub">
                読み込み中
            </div>
        );
    }

    if (!user) {
        return (
            <main className="mx-auto min-h-screen max-w-sm bg-background px-5 py-12 text-foreground">
                <h1 className="text-[28px] font-bold">3つの財布</h1>
                <p className="mt-1 text-sm text-sub">生活費・特別費・投資に分けて、残りを見ながら使う家計簿です。</p>
                <button
                    type="button"
                    onClick={handleLogin}
                    className={`${BUTTON_SUB} mt-6 flex w-full items-center justify-center gap-3`}
                >
                        <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                        </svg>
                    Googleでログイン
                </button>
                <section className="mt-10 border-t border-line pt-6">
                    <h2 className="mb-4 text-base font-bold">使い方</h2>
                    <HelpGuide />
                </section>
            </main>
        );
    }

    if (loading) {
        return (
            <div role="status" className="min-h-screen flex items-center justify-center bg-background text-sm text-sub">
                読み込み中
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-background font-sans text-foreground tabular-nums pb-28">
            <div className="max-w-md md:max-w-4xl mx-auto px-4 pb-4">
                {/* Header */}
                <header className="flex h-[60px] items-center justify-between pl-1">
                    <h1 className="text-lg font-bold">
                        3つの財布
                        {isUnlimitedArchive && appMode === 'technical' && (
                            <span className="ml-1.5 font-normal text-sub" title="無制限モード">
                                ∞
                            </span>
                        )}
                    </h1>
                    <div className="flex items-center text-[13px] text-sub">
                        <span>給料日まで{daysUntilPayday(payday)}日</span>
                        <button
                            type="button"
                            aria-label={isSettingMode ? '設定を閉じる' : '設定'}
                            onClick={() => {
                                setIsSettingMode(!isSettingMode);
                                if (!isSettingMode) setActiveView('kakeibo');
                            }}
                            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-foreground"
                        >
                            <Icon name="settings" />
                        </button>
                    </div>
                </header>

                {/* Modals */}
                {isHelpModalOpen && (
                    <Dialog title="使い方" onClose={() => setIsHelpModalOpen(false)}>
                        <HelpGuide />
                    </Dialog>
                )}

                {tacticsGuideType !== null && (
                    <Dialog
                        title={tacticsGuideType === 'defense' ? '備えの目安' : '義務と裁量の分け方'}
                        onClose={() => setTacticsGuideType(null)}
                    >
                        {tacticsGuideType === 'defense' ? (
                            <DefenseFundContent />
                        ) : (
                            <TacticsGuide type={tacticsGuideType} />
                        )}
                    </Dialog>
                )}

                {isRecoverModalOpen && (
                    <AmountDialog
                        title="投資信託から待機へ戻す"
                        description={`いまの投資信託は${formatYen(effectiveNisaTrustValue)}です。株を売ったときは、記録画面の「株の売買」で記録します。`}
                        label="戻す金額"
                        value={recoverAmount}
                        onChange={setRecoverAmount}
                        submitLabel="待機へ戻す"
                        onSubmit={handleRecover}
                        isSubmitting={isMutating}
                        onClose={() => setIsRecoverModalOpen(false)}
                    />
                )}

                {isTrustModalOpen && (
                    <AmountDialog
                        title="投資信託の評価額を更新"
                        description={`積み立てた元本は${formatYen(nisaTrustCost)}です。証券口座に出ている、いまの評価額を入れてください。空欄にすると元本と同じ額になります。`}
                        label="いまの評価額"
                        value={trustValueInput}
                        onChange={setTrustValueInput}
                        placeholder={String(nisaTrustCost)}
                        submitLabel="保存する"
                        onSubmit={handleSaveTrustValue}
                        isSubmitting={isMutating}
                        onClose={() => setIsTrustModalOpen(false)}
                    />
                )}

                {isWithdrawModalOpen && targetItem && (
                    <AmountDialog
                        title={`取り置き「${targetItem.name}」から使う`}
                        description={`いま${formatYen(targetItem.currentAmount)}あります。特別費の残高は減りません。`}
                        label="使う金額"
                        value={withdrawAmount}
                        onChange={setWithdrawAmount}
                        submitLabel="記録する"
                        onSubmit={handlePartialWithdraw}
                        isSubmitting={isMutating}
                        onClose={() => setIsWithdrawModalOpen(false)}
                    />
                )}

                {isEditModalOpen && (
                    <EditTransactionModal
                        editForm={editForm}
                        setEditForm={setEditForm}
                        // 積立取崩は新しく選べない。過去の記録を直すときだけ、編集画面が選択肢に足す
                        currentCategories={currentCategories.filter((c) => c !== '積立取崩')}
                        isStock={editIndex !== null && Boolean(history[editIndex]?.stockSymbol)}
                        handleUpdateTransaction={handleUpdateTransaction}
                        setIsEditModalOpen={setIsEditModalOpen}
                        isSubmitting={isMutating}
                        onDelete={() => {
                            if (editIndex !== null) deleteItem(editIndex);
                        }}
                    />
                )}

                <TradeModal
                    state={tradeModal}
                    heldStocks={enrichedHeld}
                    watchStocks={enrichedWatch}
                    usdJpy={usdJpy > 0 ? usdJpy : DEFAULT_USDJPY_FALLBACK}
                    isFxFallback={isFxFallback}
                    availableForStock={availableForStock}
                    onClose={() => setTradeModal((prev) => ({ ...prev, open: false }))}
                    onSubmitBuyExisting={async (params) => showToast(await handleTradeBuyExisting(params))}
                    onSubmitSell={async (params) => showToast(await handleTradeSell(params))}
                    onSubmitNew={async (params) => showToast(await handleTradeNew(params))}
                />
                {toast}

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
                        onUnlockUnlimited={handleUnlockUnlimited}
                        secretCode={secretCode}
                        setSecretCode={setSecretCode}
                        downloadCSV={downloadCSV}
                        handleUpdateSettings={handleUpdateSettings}
                        isSubmitting={isMutating}
                        setIsSettingMode={setIsSettingMode}
                        setTacticsGuideType={setTacticsGuideType}
                        userName={user.displayName?.split(' ')[0] ?? ''}
                        onOpenHelp={() => setIsHelpModalOpen(true)}
                        onLogout={handleLogout}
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
                    <WalletsView
                        monthly={{
                            life: monthlyLiving,
                            free: monthlySavingTarget,
                            invest: monthlyInvestmentTarget,
                            reserve: monthlyDefenseTarget,
                        }}
                        life={{
                            balance,
                            allowance: livingAllowance,
                            isDaily: livingBudgetMode === 'daily',
                        }}
                        free={{ balance: savings, budget: monthlySavingTarget, spent: freeSpent }}
                        surplusDestination={surplusDestination}
                        pool={
                            targetItem &&
                            (targetItem.currentAmount > 0 || (appMode === 'technical' && surplusAction === 'target'))
                                ? targetItem
                                : null
                        }
                        onOpenPoolSettings={appMode === 'technical' ? () => setIsSettingMode(true) : undefined}
                        onUsePartOfPool={() => setIsWithdrawModalOpen(true)}
                        onUseWholePool={handlePurchaseTarget}
                        invest={{
                            stock: stockSummary.valuation,
                            stockCount: portfolio.heldStocks.length,
                            stockProfit: stockSummary.profit,
                            trust: effectiveNisaTrustValue,
                            trustProfit: effectiveNisaTrustValue - nisaTrustCost,
                            cash: investCash,
                            cashForStock: availableForStock,
                            reservedForTrust: nisaReserved,
                        }}
                        onOpenStocks={() => {
                            setActiveView('finance');
                            window.scrollTo({ top: 0 });
                        }}
                        onUpdateTrustValue={() => {
                            setTrustValueInput(nisaTrustValue !== null ? String(nisaTrustValue) : '');
                            setIsTrustModalOpen(true);
                        }}
                        onRecoverTrust={() => setIsRecoverModalOpen(true)}
                        savedTotal={defenseFund + investCash + (targetItem?.currentAmount || 0) + totalAssetInvestment}
                    >
                        <ReserveCard
                            reserve={defenseFund}
                            investCash={investCash}
                            monthlyExpense={monthlyBaseExpense}
                            onMove={handleReserveMove}
                            onOpenGuide={() => setTacticsGuideType('defense')}
                        />
                    </WalletsView>
                ) : (
                    <div className="grid grid-cols-1 gap-7 md:grid-cols-2 md:gap-12">
                        <div>
                            <WalletPicker
                                wallets={walletSummaries}
                                selected={selectedWallet}
                                onSelect={selectWallet}
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveView('assets');
                                    showReserve();
                                }}
                                className="mt-2 flex h-11 w-full items-center gap-2 rounded-xl px-0.5"
                            >
                                <Icon name="shield" size={20} />
                                <span className="text-sm font-bold">備え</span>
                                {reserveInMonths !== null && (
                                    <span className="text-[13px] text-sub">{reserveInMonths.toFixed(1)}か月分</span>
                                )}
                                <span className="ml-auto text-[15px] font-bold">{formatYen(defenseFund)}</span>
                                <span className="text-sub">
                                    <Icon name="chevronRight" size={16} />
                                </span>
                            </button>
                            <RecordForm
                                wallet={selectedWallet}
                                categories={categoriesOf(selectedWallet)}
                                category={category}
                                onSelectCategory={(cat) => selectCategory(cat)}
                                amount={expense}
                                onChangeAmount={setExpense}
                                date={inputDate}
                                onChangeDate={setInputDate}
                                memo={memo}
                                onChangeMemo={setMemo}
                                actionLabel={recordActionLabel(category, {
                                    appMode,
                                    dividendSettings,
                                    surplusAction,
                                    hasPool: targetItem !== null,
                                })}
                                onSubmit={handlePayment}
                                isSubmitting={isMutating}
                                onTradeStock={selectedWallet === 'invest' ? openStockTrade : undefined}
                                onOpenGuide={
                                    isTactics && selectedWallet !== 'invest'
                                        ? () => setTacticsGuideType(selectedWallet === 'life' ? 'uncontrol' : 'control')
                                        : undefined
                                }
                            />
                        </div>
                        <div className="space-y-8">
                            <RecentRecords history={history} onEdit={startEdit} />
                            <SpendingBreakdown items={spending} />
                            {isUnlimitedArchive && <MonthlyBalances records={monthlyBalances} />}
                        </div>
                    </div>
                )}
            </div>

            {/* 下固定3タブバー */}
            {!isSettingMode && (
                <nav
                    aria-label="メイン"
                    className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-background pb-[env(safe-area-inset-bottom)]"
                >
                    <div className="mx-auto grid max-w-md grid-cols-3 px-4 py-1.5 md:max-w-4xl">
                        {(
                            [
                                { id: 'kakeibo', icon: 'pen', label: '記録' },
                                { id: 'assets', icon: 'wallet', label: '財布の中' },
                                { id: 'finance', icon: 'floors', label: '株' },
                            ] as { id: typeof activeView; icon: IconName; label: string }[]
                        ).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                aria-current={activeView === tab.id ? 'page' : undefined}
                                onClick={() => {
                                    setActiveView(tab.id);
                                    window.scrollTo({ top: 0 });
                                }}
                                className={`flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs ${
                                    activeView === tab.id ? 'font-bold text-foreground' : 'text-sub'
                                }`}
                            >
                                <span className="relative">
                                    <Icon name={tab.icon} />
                                    {tab.id === 'finance' && financeHitCount > 0 && (
                                        <span
                                            aria-label={`買い時の銘柄 ${financeHitCount}件`}
                                            className="absolute -top-1 left-4 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-free-strong px-1 text-[11px] font-bold text-free-on"
                                        >
                                            {financeHitCount}
                                        </span>
                                    )}
                                </span>
                                <span>{tab.label}</span>
                            </button>
                        ))}
                    </div>
                </nav>
            )}
        </div>
    );
}
