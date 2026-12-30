import crypto from 'crypto';

const GOOGLE_CERTS_URL =
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const DEFAULT_CERT_TTL_MS = 60 * 60 * 1000; // 1時間
const FORCE_REFRESH_COOLDOWN_MS = 60 * 1000; // 60秒
const MIN_TOKEN_LEN = 50;
const MAX_TOKEN_LEN = 16384;

export type VerifiedAuthUser = {
    uid: string;
    email?: string;
};

export type AuthCheckResult =
    | { ok: true; user: VerifiedAuthUser }
    | { ok: false; status: number; error: string };

let certsCache: {
    certs: Record<string, string>;
    expiresAt: number;
    fetchedAt: number;
} | null = null;

function parseMaxAgeMs(cacheControl: string | null): number {
    if (!cacheControl) return DEFAULT_CERT_TTL_MS;
    const m = cacheControl.match(/max-age=(\d+)/i);
    if (!m) return DEFAULT_CERT_TTL_MS;
    const seconds = Number(m[1]);
    if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_CERT_TTL_MS;
    return Math.min(seconds * 1000, 24 * 60 * 60 * 1000);
}

async function fetchGooglePublicCerts(forceRefresh: boolean): Promise<Record<string, string>> {
    const now = Date.now();
    if (certsCache) {
        if (!forceRefresh && now < certsCache.expiresAt) {
            return certsCache.certs;
        }
        if (forceRefresh && now - certsCache.fetchedAt < FORCE_REFRESH_COOLDOWN_MS) {
            return certsCache.certs;
        }
    }

    const res = await fetch(GOOGLE_CERTS_URL, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
    });
    if (!res.ok) {
        throw new Error('Failed to fetch Google public certificates');
    }
    const json = (await res.json()) as unknown;
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
        throw new Error('Invalid Google public certificates response');
    }

    const certs: Record<string, string> = {};
    for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) {
            certs[k] = v;
        }
    }

    const ttlMs = parseMaxAgeMs(res.headers.get('cache-control'));
    certsCache = {
        certs,
        expiresAt: now + ttlMs,
        fetchedAt: now,
    };
    return certs;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
    if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null;
    try {
        const text = Buffer.from(segment, 'base64url').toString('utf8');
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        return parsed as Record<string, unknown>;
    } catch {
        return null;
    }
}

export async function verifyFirebaseIdToken(
    idToken: string,
    projectId: string,
    resolveCerts: (forceRefresh: boolean) => Promise<Record<string, string>> = fetchGooglePublicCerts,
    nowMs?: number
): Promise<VerifiedAuthUser | null> {
    if (typeof idToken !== 'string' || typeof projectId !== 'string') return null;
    const trimmedProjectId = projectId.trim();
    if (!trimmedProjectId) return null;
    if (idToken.length < MIN_TOKEN_LEN || idToken.length > MAX_TOKEN_LEN) return null;

    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    if (!headerB64 || !payloadB64 || !sigB64) return null;
    if (!/^[A-Za-z0-9_-]+$/.test(sigB64)) return null;

    const header = decodeBase64UrlJson(headerB64);
    const payload = decodeBase64UrlJson(payloadB64);
    if (!header || !payload) return null;

    if (header.alg !== 'RS256') return null;
    if (typeof header.kid !== 'string' || header.kid.length === 0 || header.kid.length > 128) {
        return null;
    }

    if (payload.aud !== trimmedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${trimmedProjectId}`) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) {
        return null;
    }

    const nowSec = Math.floor((nowMs ?? Date.now()) / 1000);
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec - 5) {
        return null;
    }
    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + 60) {
        return null;
    }
    if (
        typeof payload.auth_time !== 'number' ||
        !Number.isFinite(payload.auth_time) ||
        payload.auth_time > nowSec + 60
    ) {
        return null;
    }

    let certs: Record<string, string>;
    try {
        certs = await resolveCerts(false);
    } catch {
        return null;
    }

    let pem = certs[header.kid];
    if (!pem) {
        try {
            certs = await resolveCerts(true);
            pem = certs[header.kid];
        } catch {
            return null;
        }
    }
    if (typeof pem !== 'string' || !pem.trim()) return null;

    try {
        const publicKey = pem.includes('BEGIN CERTIFICATE')
            ? new crypto.X509Certificate(pem).publicKey
            : crypto.createPublicKey(pem);
        const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
        const signature = Buffer.from(sigB64, 'base64url');
        const isValid = crypto.verify('RSA-SHA256', signedData, publicKey, signature);
        if (!isValid) return null;
    } catch {
        return null;
    }

    return {
        uid: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : undefined,
    };
}

export async function requireApiAuth(req: Request): Promise<AuthCheckResult> {
    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().trim().startsWith('application/json')) {
        return {
            ok: false,
            status: 415,
            error: 'リクエスト形式が不正です。',
        };
    }

    const authHeader = req.headers.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(\S+)$/i);
    if (!match || !match[1]) {
        return {
            ok: false,
            status: 401,
            error: 'ログイン認証が必要です。再度ログインしてお試しください。',
        };
    }

    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || '';
    if (!projectId) {
        return {
            ok: false,
            status: 500,
            error: 'サーバー側の認証設定が未完了です。',
        };
    }

    const user = await verifyFirebaseIdToken(match[1], projectId);
    if (!user) {
        return {
            ok: false,
            status: 401,
            error: 'ログインの有効期限が切れているか認証が無効です。再度ログインしてください。',
        };
    }

    return { ok: true, user };
}
