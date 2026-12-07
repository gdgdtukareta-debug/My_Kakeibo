import React, { useState } from 'react';
import { GasSyncConfig, StockSheetTarget } from '@/app/types';

export type SyncMergeMode = 'merge' | 'replace';

type GasSyncPanelProps = {
    gasConfig: GasSyncConfig;
    heldCount: number;
    watchCount: number;
    recommendedCount: number;
    onSaveConfig: (config: GasSyncConfig) => Promise<void>;
    onSyncSheets: (
        sheets: StockSheetTarget[],
        mergeMode: SyncMergeMode,
        overrideConfig?: GasSyncConfig
    ) => Promise<{ message: string }>;
    onPushSheets: (
        sheets: Array<'held' | 'watch'>,
        overrideConfig?: GasSyncConfig
    ) => Promise<{ message: string }>;
};

export const GasSyncPanel: React.FC<GasSyncPanelProps> = ({
    gasConfig,
    heldCount,
    watchCount,
    recommendedCount,
    onSaveConfig,
    onSyncSheets,
    onPushSheets,
}) => {
    const [webAppUrl, setWebAppUrl] = useState(gasConfig.webAppUrl || '');
    const [passphrase, setPassphrase] = useState(gasConfig.passphrase || '');
    const [showPass, setShowPass] = useState(false);
    const [mergeMode, setMergeMode] = useState<SyncMergeMode>('merge');
    const [saving, setSaving] = useState(false);
    const [syncingLabel, setSyncingLabel] = useState<string | null>(null);
    const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
    const [pushStatusMsg, setPushStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

    const handleSave = async () => {
        setSaving(true);
        setStatusMsg(null);
        try {
            await onSaveConfig({
                ...gasConfig,
                webAppUrl: webAppUrl.trim(),
                passphrase: passphrase.trim(),
            });
            setStatusMsg({ type: 'ok', text: '連携設定を保存しました！' });
        } catch (err) {
            setStatusMsg({
                type: 'err',
                text: err instanceof Error ? err.message : '保存に失敗しました。',
            });
        } finally {
            setSaving(false);
        }
    };

    const runSync = async (sheets: StockSheetTarget[], label: string) => {
        if (!webAppUrl.trim() || !passphrase.trim()) {
            setStatusMsg({
                type: 'err',
                text: '先に「GASウェブアプリURL」と「合言葉」を入力してください。',
            });
            return;
        }
        setSyncingLabel(label);
        setStatusMsg(null);
        try {
            const currentCfg: GasSyncConfig = {
                ...gasConfig,
                webAppUrl: webAppUrl.trim(),
                passphrase: passphrase.trim(),
            };
            const res = await onSyncSheets(sheets, mergeMode, currentCfg);
            setStatusMsg({ type: 'ok', text: res.message });
        } catch (err) {
            setStatusMsg({
                type: 'err',
                text: err instanceof Error ? err.message : '取り込みに失敗しました。',
            });
        } finally {
            setSyncingLabel(null);
        }
    };

    const runPush = async (sheets: Array<'held' | 'watch'>, label: string, targetTitle: string) => {
        if (!webAppUrl.trim() || !passphrase.trim()) {
            setPushStatusMsg({
                type: 'err',
                text: '先に「GASウェブアプリURL」と「合言葉」を入力してください。',
            });
            return;
        }
        const ok = window.confirm(
            `家計簿アプリの最新データで、スプレッドシートの「${targetTitle}」（1〜19列目）を丸ごと更新します。\nよろしいですか？（シート4「おすすめ」は変更されません）`
        );
        if (!ok) return;

        setSyncingLabel(label);
        setPushStatusMsg(null);
        try {
            const currentCfg: GasSyncConfig = {
                ...gasConfig,
                webAppUrl: webAppUrl.trim(),
                passphrase: passphrase.trim(),
            };
            const res = await onPushSheets(sheets, currentCfg);
            setPushStatusMsg({ type: 'ok', text: res.message });
        } catch (err) {
            setPushStatusMsg({
                type: 'err',
                text: err instanceof Error ? err.message : 'スプレッドシートへの送信に失敗しました。',
            });
        } finally {
            setSyncingLabel(null);
        }
    };

    return (
        <div className="flex flex-col gap-4">
            {/* 接続設定 */}
            <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 border-indigo-500/30 shadow-md">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="font-bold text-base text-white flex items-center gap-2">
                        <span>🔗</span> Googleスプレッドシート連携設定
                    </h2>
                    {gasConfig.lastSyncedAt && (
                        <span className="text-[11px] text-slate-400">
                            最終取込: {new Date(gasConfig.lastSyncedAt).toLocaleString('ja-JP')}
                        </span>
                    )}
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                    スプレッドシート連携用の専用GAS（合言葉付き）のURLと合言葉を入れておくと、ボタン1回で最新の銘柄データを取り込んだり、逆に家計簿アプリの最新状態をスプレッドシートへ送ったりできます。
                </p>

                <div className="flex flex-col gap-3 text-xs">
                    <div>
                        <label className="block text-slate-300 font-semibold mb-1">
                            GASウェブアプリのURL
                        </label>
                        <input
                            type="url"
                            value={webAppUrl}
                            onChange={(e) => setWebAppUrl(e.target.value)}
                            placeholder="https://script.google.com/macros/s/xxxxx/exec"
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                        />
                    </div>

                    <div>
                        <label className="block text-slate-300 font-semibold mb-1">
                            合言葉（GASに設定したものと同じ文字）
                        </label>
                        <div className="flex gap-2">
                            <input
                                type={showPass ? 'text' : 'password'}
                                value={passphrase}
                                onChange={(e) => setPassphrase(e.target.value)}
                                placeholder="設定した合言葉を入力"
                                className="flex-1 bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPass((p) => !p)}
                                className="px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-semibold"
                            >
                                {showPass ? '隠す' : '表示'}
                            </button>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || syncingLabel !== null}
                        className="bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-indigo-500/40 font-bold py-2.5 rounded-xl transition disabled:opacity-50"
                    >
                        {saving ? '保存中…' : '💾 URLと合言葉を保存する'}
                    </button>
                </div>
            </div>

            {/* ワンボタン取り込み */}
            <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 border-teal-500/30 shadow-md">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="font-bold text-sm text-white flex items-center gap-1.5">
                        <span>📥</span> ワンボタン取り込み
                    </h3>
                    <span className="text-[11px] text-slate-400">
                        現在：保有 {heldCount}件 ／ 検討 {watchCount}件 ／ おすすめ {recommendedCount}件
                    </span>
                </div>

                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 flex flex-col gap-2 text-xs">
                    <span className="font-semibold text-slate-200">取り込み方の選択</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label
                            className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                                mergeMode === 'merge'
                                    ? 'bg-indigo-950/40 border-indigo-500/60 text-white'
                                    : 'bg-slate-900/60 border-slate-800 text-slate-400'
                            }`}
                        >
                            <input
                                type="radio"
                                name="sync-merge-mode"
                                checked={mergeMode === 'merge'}
                                onChange={() => setMergeMode('merge')}
                                className="mt-0.5"
                            />
                            <div>
                                <div className="font-bold">追加・更新（おすすめ）</div>
                                <div className="text-[10px] opacity-80">
                                    アプリにない銘柄を追加し、同じ銘柄は最新の内容で上書きします
                                </div>
                            </div>
                        </label>
                        <label
                            className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                                mergeMode === 'replace'
                                    ? 'bg-amber-950/40 border-amber-500/60 text-white'
                                    : 'bg-slate-900/60 border-slate-800 text-slate-400'
                            }`}
                        >
                            <input
                                type="radio"
                                name="sync-merge-mode"
                                checked={mergeMode === 'replace'}
                                onChange={() => setMergeMode('replace')}
                                className="mt-0.5"
                            />
                            <div>
                                <div className="font-bold">丸ごと置き換え</div>
                                <div className="text-[10px] opacity-80">
                                    対象タブの今の一覧を消して、スプレッドシートの通りに作り直します
                                </div>
                            </div>
                        </label>
                    </div>
                </div>

                {statusMsg && (
                    <div
                        className={`rounded-xl p-3 text-xs font-semibold leading-relaxed border ${
                            statusMsg.type === 'ok'
                                ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                                : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        }`}
                    >
                        {statusMsg.type === 'ok' ? '✅ ' : '⚠️ '}
                        {statusMsg.text}
                    </div>
                )}

                <div className="flex flex-col gap-2.5 text-xs">
                    <button
                        type="button"
                        disabled={syncingLabel !== null}
                        onClick={() => runSync(['held', 'watch', 'recommended'], 'all')}
                        className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-bold shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        <span>{syncingLabel === 'all' ? '⏳ 取り込み中…' : '📥 初回お引越し（シート1・2・4をまとめて取り込む）'}</span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                            type="button"
                            disabled={syncingLabel !== null}
                            onClick={() => runSync(['watch'], 'watch')}
                            className="py-3 px-3 rounded-xl bg-teal-600/25 hover:bg-teal-600 text-teal-200 hover:text-white border border-teal-500/45 font-bold transition disabled:opacity-50"
                        >
                            {syncingLabel === 'watch'
                                ? '⏳ 取り込み中…'
                                : '🎯 シート2（購入検討）を取り込む'}
                        </button>
                        <button
                            type="button"
                            disabled={syncingLabel !== null}
                            onClick={() => runSync(['recommended'], 'recommended')}
                            className="py-3 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-slate-950 border border-amber-500/45 font-bold transition disabled:opacity-50"
                        >
                            {syncingLabel === 'recommended'
                                ? '⏳ 取り込み中…'
                                : '✨ シート4（おすすめ）を取り込む'}
                        </button>
                    </div>
                </div>
            </div>

            {/* スプレッドシートへ送る（書き戻し） */}
            <div className="card-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 border-emerald-500/30 shadow-md">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="font-bold text-sm text-white flex items-center gap-1.5">
                        <span>📤</span> スプレッドシートへ最新情報を送る
                    </h3>
                    {gasConfig.lastPushedAt && (
                        <span className="text-[11px] text-slate-400">
                            最終送信: {new Date(gasConfig.lastPushedAt).toLocaleString('ja-JP')}
                        </span>
                    )}
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                    家計簿アプリで更新した保有株や購入検討リストを、スプレッドシート（シート1・シート2の1〜19列目）へ最新状態で上書き反映します。シート4（おすすめ）は上書きしません。
                </p>

                {pushStatusMsg && (
                    <div
                        className={`rounded-xl p-3 text-xs font-semibold leading-relaxed border ${
                            pushStatusMsg.type === 'ok'
                                ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                                : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        }`}
                    >
                        {pushStatusMsg.type === 'ok' ? '✅ ' : '⚠️ '}
                        {pushStatusMsg.text}
                    </div>
                )}

                <div className="flex flex-col gap-2.5 text-xs">
                    <button
                        type="button"
                        disabled={syncingLabel !== null}
                        onClick={() => runPush(['held', 'watch'], 'push-all', 'シート1（保有銘柄）とシート2（購入検討）')}
                        className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        <span>
                            {syncingLabel === 'push-all'
                                ? '⏳ 送信中…'
                                : `📤 最新データをまとめて送る（保有 ${heldCount}件 ＋ 検討 ${watchCount}件）`}
                        </span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                            type="button"
                            disabled={syncingLabel !== null}
                            onClick={() => runPush(['held'], 'push-held', 'シート1（保有銘柄）')}
                            className="py-3 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 font-bold transition disabled:opacity-50"
                        >
                            {syncingLabel === 'push-held'
                                ? '⏳ 送信中…'
                                : `📊 シート1（保有 ${heldCount}件）だけ送る`}
                        </button>
                        <button
                            type="button"
                            disabled={syncingLabel !== null}
                            onClick={() => runPush(['watch'], 'push-watch', 'シート2（購入検討）')}
                            className="py-3 px-3 rounded-xl bg-cyan-600/20 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-500/40 font-bold transition disabled:opacity-50"
                        >
                            {syncingLabel === 'push-watch'
                                ? '⏳ 送信中…'
                                : `🎯 シート2（検討 ${watchCount}件）だけ送る`}
                        </button>
                    </div>
                </div>

                <details className="text-xs bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                    <summary className="font-semibold text-slate-300 cursor-pointer">
                        💡 どうやってスプレッドシートとつなぐの？（手順を見る）
                    </summary>
                    <ol className="mt-2 space-y-1.5 text-[11px] text-slate-400 list-decimal pl-4 leading-relaxed">
                        <li>
                            元のFinanceアプリのGASとは別に、Google Apps Script（<code>https://script.google.com</code>）で「新しいプロジェクト」を作成します（元のアプリ画面は「自分のみ」のままで安全です）。
                        </li>
                        <li>
                            このアプリ内の <code>gas-bridge/ReadOnlyBridge.gs</code> の中身をすべてコピーし、新しいプロジェクトに貼り付けます。
                        </li>
                        <li>
                            コード上部の「スプレッドシートのURL（またはID）」と「合言葉」を自分のものに書き換えて保存します。
                        </li>
                        <li>
                            右上の「デプロイ」→「新しいデプロイ（更新時はデプロイを管理から新バージョン）」→「ウェブアプリ」で、実行するユーザー「自分」、アクセスできるユーザー「全員」にして公開し、出てきたURLと合言葉を上の欄に入力して保存します。
                        </li>
                    </ol>
                </details>
            </div>
        </div>
    );
};
