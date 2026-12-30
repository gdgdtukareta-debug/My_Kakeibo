import crypto from "crypto";
import { requireApiAuth } from "@/lib/serverAuth";

// 短時間の連続試行（総当たり攻撃）を防ぐための簡易記録（ログインUID単位）
const attemptLog = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10分
const MAX_LOG_ENTRIES = 1000;
const MAX_CODE_LEN = 64;

function pruneAttemptLog(now: number) {
  for (const [k, v] of attemptLog.entries()) {
    if (now >= v.resetAt) {
      attemptLog.delete(k);
    }
  }
  while (attemptLog.size > MAX_LOG_ENTRIES) {
    const oldestKey = attemptLog.keys().next().value;
    if (!oldestKey) break;
    attemptLog.delete(oldestKey);
  }
}

export async function POST(req: Request) {
  try {
    const authCheck = await requireApiAuth(req);
    if (!authCheck.ok) {
      return Response.json(
        { ok: false, message: authCheck.error, error: authCheck.error },
        { status: authCheck.status }
      );
    }

    const rateKey = `uid:${authCheck.user.uid}`;
    const now = Date.now();
    pruneAttemptLog(now);

    const record = attemptLog.get(rateKey);
    if (record && now < record.resetAt) {
      if (record.count >= MAX_ATTEMPTS) {
        return Response.json(
          { ok: false, message: "試行回数が上限を超えました。しばらく時間を置いてから再度お試しください。" },
          { status: 429 }
        );
      }
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || typeof body.code !== "string") {
      return Response.json(
        { ok: false, message: "コードを入力してください。" },
        { status: 400 }
      );
    }

    const code = body.code.trim();
    if (!code) {
      return Response.json(
        { ok: false, message: "コードを入力してください。" },
        { status: 400 }
      );
    }
    if (code.length > MAX_CODE_LEN) {
      return Response.json(
        { ok: false, message: "コードは64文字以内で入力してください。" },
        { status: 400 }
      );
    }

    const expectedCode = process.env.UNLIMITED_ARCHIVE_SECRET_CODE?.trim() || "";
    const unlockProof = process.env.UNLIMITED_UNLOCK_CAPABILITY_TOKEN?.trim() || "";
    if (!expectedCode || !unlockProof) {
      return Response.json(
        { ok: false, message: "サーバー側の認証設定が未完了です。" },
        { status: 500 }
      );
    }

    // 処理時間の差から暗証番号を推測されないよう、ハッシュ化して一定時間で比較する
    const inputHash = crypto.createHash("sha256").update(code).digest();
    const expectedHash = crypto.createHash("sha256").update(expectedCode).digest();
    const isValid = crypto.timingSafeEqual(inputHash, expectedHash);

    if (!isValid) {
      const current = attemptLog.get(rateKey);
      if (!current || now >= current.resetAt) {
        attemptLog.set(rateKey, { count: 1, resetAt: now + WINDOW_MS });
      } else {
        current.count += 1;
      }
      return Response.json(
        { ok: false, message: "コードが違います" },
        { status: 401 }
      );
    }

    attemptLog.delete(rateKey);
    return Response.json({ ok: true, unlockProof });
  } catch {
    return Response.json(
      { ok: false, message: "認証処理中にエラーが発生しました" },
      { status: 500 }
    );
  }
}
