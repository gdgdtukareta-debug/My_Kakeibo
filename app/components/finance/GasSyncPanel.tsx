import React, { useState } from 'react';
import { GasSyncConfig, StockSheetTarget } from '@/app/types';
import {
    MAX_GAS_PASSPHRASE_LEN,
    MIN_GAS_PASSPHRASE_LEN,
    isValidGasWebAppUrl,
} from '@/lib/financeUtils';
import { BUTTON_MAIN, BUTTON_SUB, Field, INPUT, SUMMARY, Segmented } from '../ui';

const PLACEHOLDER_PASSPHRASE = 'ここに好きな合言葉を入れてください';

function validateGasConfigInput(rawUrl: string, rawPass: string): string | null {
    const url = rawUrl.trim();
    const pass = rawPass.trim();
    if (!url || !isValidGasWebAppUrl(url)) {
        return 'GASのウェブアプリのURLは「https://script.google.com/macros/s/.../exec」の形式で入れてください。';
    }
    if (pass.length < MIN_GAS_PASSPHRASE_LEN || pass.length > MAX_GAS_PASSPHRASE_LEN || pass === PLACEHOLDER_PASSPHRASE) {
        return `合言葉は${MIN_GAS_PASSPHRASE_LEN}〜${MAX_GAS_PASSPHRASE_LEN}文字の推測されにくい文字で入れてください。`;
    }
    return null;
}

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

type StatusMessage = { type: 'ok' | 'err'; text: string };

const Status = ({ message }: { message: StatusMessage | null }) =>
    message && (
        <p role="status" className={`text-sm ${message.type === 'err' ? 'text-alert' : 'font-bold'}`}>
            {message.text}
        </p>
    );

const formatTime = (iso: string) =>
    new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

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
    const [statusMsg, setStatusMsg] = useState<StatusMessage | null>(null);
    const [configStatusMsg, setConfigStatusMsg] = useState<StatusMessage | null>(null);
    const [pushStatusMsg, setPushStatusMsg] = useState<StatusMessage | null>(null);

    const handleSave = async () => {
        const trimmedUrl = webAppUrl.trim();
        const trimmedPass = passphrase.trim();
        if (trimmedUrl || trimmedPass) {
            const errText = validateGasConfigInput(trimmedUrl, trimmedPass);
            if (errText) {
                setConfigStatusMsg({ type: 'err', text: errText });
                return;
            }
        }
        setSaving(true);
        setConfigStatusMsg(null);
        try {
            await onSaveConfig({
                ...gasConfig,
                webAppUrl: trimmedUrl,
                passphrase: trimmedPass,
            });
            setConfigStatusMsg({ type: 'ok', text: '保存しました' });
        } catch (err) {
            setConfigStatusMsg({
                type: 'err',
                text: err instanceof Error ? err.message : '保存に失敗しました。',
            });
        } finally {
            setSaving(false);
        }
    };

    const runSync = async (sheets: StockSheetTarget[], label: string) => {
        const errText = validateGasConfigInput(webAppUrl, passphrase);
        if (errText) {
            setStatusMsg({ type: 'err', text: errText });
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
        const errText = validateGasConfigInput(webAppUrl, passphrase);
        if (errText) {
            setPushStatusMsg({ type: 'err', text: errText });
            return;
        }
        if (sheets.includes('held') && heldCount === 0) {
            setPushStatusMsg({
                type: 'err',
                text: '保有銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信できません。',
            });
            return;
        }
        if (sheets.includes('watch') && watchCount === 0) {
            setPushStatusMsg({
                type: 'err',
                text: '検討銘柄が0件のため、スプレッドシートのデータ消去を防ぐため送信できません。',
            });
            return;
        }
        const ok = window.confirm(
            `スプレッドシートの${targetTitle}の1〜19列目を、このアプリの内容で上書きします。よろしいですか？\n（シート4のおすすめは変わりません）`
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

    const isBusy = syncingLabel !== null;

    return (
        <div className="space-y-8 pt-5">
            <section className="space-y-3">
                <h3 className="text-base font-bold">スプレッドシートから取り込む</h3>
                <p className="text-[13px] text-sub">
                    保有 {heldCount}、検討 {watchCount}、おすすめ {recommendedCount}
                    {gasConfig.lastSyncedAt && `。前回の取り込み ${formatTime(gasConfig.lastSyncedAt)}`}
                </p>
                <Segmented
                    label="取り込み方"
                    options={[
                        { id: 'merge', label: '追加と更新' },
                        { id: 'replace', label: 'すべて置き換え' },
                    ]}
                    value={mergeMode}
                    onChange={setMergeMode}
                />
                <p className={`text-[13px] ${mergeMode === 'replace' ? 'text-alert' : 'text-sub'}`}>
                    {mergeMode === 'merge'
                        ? 'アプリにない銘柄を足し、同じ銘柄は新しい内容に更新します。'
                        : 'いまの一覧を消して、スプレッドシートのとおりに作り直します。'}
                </p>
                <Status message={statusMsg} />
                <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => runSync(['held', 'watch', 'recommended'], 'all')}
                    className={`${BUTTON_MAIN} w-full`}
                >
                    {syncingLabel === 'all' ? '取り込んでいます' : 'すべて取り込む'}
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                    <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runSync(['watch'], 'watch')}
                        className={BUTTON_SUB}
                    >
                        {syncingLabel === 'watch' ? '取り込み中' : '検討だけ'}
                    </button>
                    <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runSync(['recommended'], 'recommended')}
                        className={BUTTON_SUB}
                    >
                        {syncingLabel === 'recommended' ? '取り込み中' : 'おすすめだけ'}
                    </button>
                </div>
            </section>

            <section className="space-y-3 border-t border-line pt-6">
                <h3 className="text-base font-bold">スプレッドシートへ送る</h3>
                <p className="text-[13px] text-sub">
                    保有（シート1）と検討（シート2）の1〜19列目を、このアプリの内容で上書きします。
                    {gasConfig.lastPushedAt && `前回の送信 ${formatTime(gasConfig.lastPushedAt)}`}
                </p>
                <Status message={pushStatusMsg} />
                <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => runPush(['held', 'watch'], 'push-all', '「保有」と「検討」')}
                    className={`${BUTTON_MAIN} w-full`}
                >
                    {syncingLabel === 'push-all' ? '送っています' : '保有と検討を送る'}
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                    <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runPush(['held'], 'push-held', '「保有」')}
                        className={BUTTON_SUB}
                    >
                        {syncingLabel === 'push-held' ? '送信中' : '保有だけ'}
                    </button>
                    <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runPush(['watch'], 'push-watch', '「検討」')}
                        className={BUTTON_SUB}
                    >
                        {syncingLabel === 'push-watch' ? '送信中' : '検討だけ'}
                    </button>
                </div>
            </section>

            <section className="space-y-3 border-t border-line pt-6">
                <h3 className="text-base font-bold">つなぐ設定</h3>
                <Field label="GASのウェブアプリのURL">
                    <input
                        type="url"
                        className={INPUT}
                        placeholder="https://script.google.com/macros/s/xxxxx/exec"
                        value={webAppUrl}
                        onChange={(e) => setWebAppUrl(e.target.value)}
                    />
                </Field>
                <div className="flex items-end gap-2">
                    <Field label="合言葉（12文字以上・GASと同じもの）" className="min-w-0 flex-1">
                        <input
                            type={showPass ? 'text' : 'password'}
                            maxLength={MAX_GAS_PASSPHRASE_LEN}
                            className={INPUT}
                            value={passphrase}
                            onChange={(e) => setPassphrase(e.target.value)}
                        />
                    </Field>
                    <button type="button" onClick={() => setShowPass((p) => !p)} className={`${BUTTON_SUB} shrink-0`}>
                        {showPass ? '隠す' : '見せる'}
                    </button>
                </div>
                <button type="button" disabled={saving || isBusy} onClick={handleSave} className={`${BUTTON_SUB} w-full`}>
                    {saving ? '保存しています' : 'URLと合言葉を保存'}
                </button>
                <Status message={configStatusMsg} />
                <details>
                    <summary className={SUMMARY}>つなぎ方を見る</summary>
                    <ol className="list-decimal space-y-2 pb-3 pl-5 text-sm leading-relaxed">
                        <li>
                            Google Apps Script（script.google.com）で、新しいプロジェクトを作ります。元のアプリのGASはそのままで大丈夫です。
                        </li>
                        <li>
                            このアプリの <code>gas-bridge/StockSyncBridge.gs</code> の中身をすべて貼り付けます。
                        </li>
                        <li>コードの上のほうにある、スプレッドシートのURLと12文字以上の合言葉を自分のものに書き換えて保存します（より安全な「スクリプト プロパティ」でも設定できます）。</li>
                        <li>
                            右上の「デプロイ」から「新しいデプロイ」、「ウェブアプリ」と進み、実行するユーザーを「自分」、アクセスできるユーザーを「全員」にして公開します。更新するときは「デプロイを管理」から新しいバージョンにします。
                        </li>
                        <li>出てきたURLと12文字以上の合言葉を、上の欄に入れて保存します。</li>
                    </ol>
                </details>
            </section>
        </div>
    );
};
