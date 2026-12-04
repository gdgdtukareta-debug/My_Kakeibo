import crypto from "crypto";

// 短時間の連続試行（総当たり攻撃）を防ぐための簡易記録
const attemptLog = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10分

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";

    const now = Date.now();
    const record = attemptLog.get(ip);

    if (record && now < record.resetAt) {
      if (record.count >= MAX_ATTEMPTS) {
        return Response.json(
          { ok: false, message: "試行回数が上限を超えました。しばらく時間を置いてから再度お試しください。" },
          { status: 429 }
        );
      }
    } else if (record && now >= record.resetAt) {
      attemptLog.delete(ip);
    }

    const body = await req.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.trim() : "";

    const expectedCode = process.env.UNLIMITED_ARCHIVE_SECRET_CODE;
    if (!expectedCode) {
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
      const current = attemptLog.get(ip);
      if (!current || now >= current.resetAt) {
        attemptLog.set(ip, { count: 1, resetAt: now + WINDOW_MS });
      } else {
        current.count += 1;
      }
      return Response.json(
        { ok: false, message: "コードが違います" },
        { status: 401 }
      );
    }

    attemptLog.delete(ip);
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { ok: false, message: "認証処理中にエラーが発生しました" },
      { status: 500 }
    );
  }
}
