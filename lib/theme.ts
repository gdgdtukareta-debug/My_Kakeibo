import type { ThemeOption } from '@/app/types';

export const THEME_STORAGE_KEY = 'kakeibo-theme';
export const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/** この端末に控えてあるテーマ設定。クラウドの設定を読み込むまでの表示に使う */
export function readStoredTheme(): ThemeOption {
    if (typeof window === 'undefined') return 'system';
    try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
        return 'system';
    }
}

export function storeTheme(theme: ThemeOption): void {
    try {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // 保存できない環境では、クラウドの設定を読み込んだ時点で反映される
    }
}

export function subscribeSystemDark(onChange: () => void): () => void {
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
}

export function getSystemDark(): boolean {
    return window.matchMedia(DARK_MEDIA_QUERY).matches;
}

/** 最初の描画より前に .dark を付け、起動時のちらつきを防ぐ */
export const THEME_INIT_SCRIPT = `(function(){var t=null;try{t=localStorage.getItem('${THEME_STORAGE_KEY}')}catch(e){}if(t==='dark'||(t!=='light'&&matchMedia('${DARK_MEDIA_QUERY}').matches))document.documentElement.classList.add('dark')})()`;
