export type Transaction = {
    amount: number;
    category: string;
    memo: string;
    date: string;
    type?: 'expense' | 'income' | 'transfer';
    isSplit?: boolean;
    investAmount?: number;
    poolAmount?: number;
    defenseAmount?: number;
    /** 備えに入れたお金を投資の待機から移したとき。編集・削除で待機に戻すために残す */
    fundedFrom?: 'investCash';
    stockSymbol?: string;
};

export type Subscription = {
    id: number;
    name: string;
    amount: number;
    payDay: number | "";
    category: string;
    lastPaidMonth: string;
};

export type TargetItem = {
    name: string;
    targetAmount: number;
    currentAmount: number;
};

export type MonthlyBalanceRecord = {
    month: string;
    uncontrol: number;
    control: number;
};

export type AppMode = 'simple' | 'technical';
export type ThemeOption = 'light' | 'dark' | 'system';
export type BudgetMode = 'daily' | 'monthly';
export type SurplusAction = 'defense' | 'invest' | 'target' | 'save';

export type DividendDistributionMode = 'invest100' | 'split';
export type DividendOtherTarget = 'target' | 'defense';

export type DividendSettings = {
    mode: DividendDistributionMode;
    investRatio: number;
    otherTarget: DividendOtherTarget;
};

export type Archives = { [key: string]: Transaction[] };

export type NisaSettings = {
    enabled: boolean;
    amount: number;
    day: number;
    lastProcessedMonth: string;
};

export type StrategyFloor = '1F' | '2F' | '3F';

export type ZoneStatus = 'no_zone' | 'unknown' | 'below' | 'in' | 'near' | 'far';

export type ZoneEvaluation = {
    low: number | null;
    high: number | null;
    effLow: number | null;
    effHigh: number | null;
    status: ZoneStatus;
    distancePct: number | null;
    yieldAtHigh: number | null;
    yieldAtLow: number | null;
};

export type LineStatus =
    | 'core_in'
    | 'probe_in'
    | 'core_near'
    | 'probe_near'
    | 'far'
    | 'no_zone'
    | 'unknown';

export type StockSheetTarget = 'held' | 'watch' | 'recommended';

export type MarketFilter = 'all' | 'jp' | 'foreign';

export type StockItem = {
    id: string;
    sheetTarget: StockSheetTarget;
    type: string;
    symbol: string;
    isUS: boolean;
    currency: 'JPY' | 'USD';
    name: string;
    account: string;
    shares: number;
    sharesUnit: string;
    avgPrice: number;
    priceUnit: string;
    dividend: number;
    isTarget: boolean;
    memo: string;
    probeLow: number | null;
    probeHigh: number | null;
    coreLow: number | null;
    coreHigh: number | null;
    strategyFloors: StrategyFloor[];
    sector: string;
    purchaseDate: string;
    exitPrice: number | null;
};

export type MarketQuote = {
    currentPrice: number;
    week52High: number;
    week52Low: number;
    priceChange: number;
    priceChangePercent: number;
    metaName?: string;
    isError: boolean;
};

export type EnrichedStock = StockItem & {
    ticker: string;
    isHeld: boolean;
    isLegacyNonDomestic: boolean;
    isPriceError: boolean;
    currentPrice: number;
    currentPriceJpy: number;
    priceChange: number;
    priceChangePercent: number;
    week52High: number;
    week52Low: number;
    avgPriceJpy: number;
    valuationJpy: number;
    costJpy: number;
    profitJpy: number;
    profitRate: number;
    annualDividend: number;
    annualDividendJpy: number;
    rawDropFromAvg: number;
    dropFromAvg: number;
    isPlus20FromAvg: boolean;
    dividendYield: number;
    holdingLabel: string;
    isOver3Years: boolean;
    isBelowExitPrice: boolean;
    probeZone: ZoneEvaluation;
    coreZone: ZoneEvaluation;
    lineStatus: LineStatus;
    nearestLineDistancePct: number | null;
};

export type GasSyncConfig = {
    webAppUrl: string;
    passphrase: string;
    lastSyncedAt?: string;
    lastPushedAt?: string;
};

export type PortfolioData = {
    heldStocks: StockItem[];
    watchStocks: StockItem[];
    recommendedStocks: StockItem[];
    lastKnownUsdJpy?: number;
    cachedStockValuationJpy?: number;
    cachedStockCostJpy?: number;
    gasConfig?: GasSyncConfig;
};
