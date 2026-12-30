import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { describe } from 'node:test';

import { requireApiAuth, verifyFirebaseIdToken } from './serverAuth';

const PROJECT_ID = 'kakeibo-test-project';
const KEY_ID = 'test-key-1';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
});
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

function b64url(obj: Record<string, unknown>): string {
    return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, signKey = privateKey): string {
    const signingInput = `${b64url(header)}.${b64url(payload)}`;
    const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), signKey);
    return `${signingInput}.${sig.toString('base64url')}`;
}

function makeValidPayload(nowSec: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        aud: PROJECT_ID,
        iss: `https://securetoken.google.com/${PROJECT_ID}`,
        sub: 'user-abc-123',
        email: 'test@example.com',
        iat: nowSec - 60,
        auth_time: nowSec - 120,
        exp: nowSec + 3600,
        ...overrides,
    };
}

describe('SEC-02: Firebase IDトークン検証 (serverAuth)', () => {
    const nowMs = Date.UTC(2026, 11, 30, 3, 0, 0);
    const nowSec = Math.floor(nowMs / 1000);
    const certsResolver = async () => ({ [KEY_ID]: publicPem });

    test('正規のRS256 IDトークンは検証成功しuidを返す', async () => {
        const token = signJwt({ alg: 'RS256', kid: KEY_ID }, makeValidPayload(nowSec));
        const user = await verifyFirebaseIdToken(token, PROJECT_ID, certsResolver, nowMs);
        assert.deepEqual(user, { uid: 'user-abc-123', email: 'test@example.com' });
    });

    test('改ざんされたペイロードのトークンは拒否される', async () => {
        const token = signJwt({ alg: 'RS256', kid: KEY_ID }, makeValidPayload(nowSec));
        const parts = token.split('.');
        const tamperedPayload = b64url(makeValidPayload(nowSec, { sub: 'attacker-uid' }));
        const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
        assert.equal(await verifyFirebaseIdToken(tampered, PROJECT_ID, certsResolver, nowMs), null);
    });

    test('期限切れ・aud違い・iss違い・alg違い・未知kidのトークンは拒否される', async () => {
        const expired = signJwt({ alg: 'RS256', kid: KEY_ID }, makeValidPayload(nowSec, { exp: nowSec - 30 }));
        const wrongAud = signJwt({ alg: 'RS256', kid: KEY_ID }, makeValidPayload(nowSec, { aud: 'other-project' }));
        const wrongIss = signJwt(
            { alg: 'RS256', kid: KEY_ID },
            makeValidPayload(nowSec, { iss: 'https://evil.example.com/other' })
        );
        const wrongAlg = signJwt({ alg: 'HS256', kid: KEY_ID }, makeValidPayload(nowSec));
        const unknownKid = signJwt({ alg: 'RS256', kid: 'missing-kid' }, makeValidPayload(nowSec));

        assert.equal(await verifyFirebaseIdToken(expired, PROJECT_ID, certsResolver, nowMs), null);
        assert.equal(await verifyFirebaseIdToken(wrongAud, PROJECT_ID, certsResolver, nowMs), null);
        assert.equal(await verifyFirebaseIdToken(wrongIss, PROJECT_ID, certsResolver, nowMs), null);
        assert.equal(await verifyFirebaseIdToken(wrongAlg, PROJECT_ID, certsResolver, nowMs), null);
        assert.equal(await verifyFirebaseIdToken(unknownKid, PROJECT_ID, certsResolver, nowMs), null);
    });

    test('requireApiAuth は Content-Type 不正や Authorization 欠如を拒否する', async () => {
        const wrongTypeReq = new Request('http://localhost/api/stocks', {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain', Authorization: 'Bearer dummy' },
            body: '{}',
        });
        const r1 = await requireApiAuth(wrongTypeReq);
        assert.equal(r1.ok, false);
        if (!r1.ok) assert.equal(r1.status, 415);

        const missingAuthReq = new Request('http://localhost/api/stocks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
        const r2 = await requireApiAuth(missingAuthReq);
        assert.equal(r2.ok, false);
        if (!r2.ok) assert.equal(r2.status, 401);
    });
});
