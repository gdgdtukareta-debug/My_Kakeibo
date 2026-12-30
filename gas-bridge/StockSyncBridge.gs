/**
 * ====================================================================
 * 家計簿アプリ連携用：別プロジェクト専用・双方向ブリッジ (StockSyncBridge.gs)
 * ====================================================================
 * 【大切なお知らせ】
 * 既存のFinanceアプリのプロジェクト（コード.gs）には絶対に貼らないでください。
 * 必ず https://script.google.com で「新しいプロジェクト」を作成し、
 * その中のコードをすべて消して、この中身をそのまま貼り付けてください。
 *
 * ・ブラウザでURLを直接開いても資産や画面は一切表示されません。
 * ・合言葉が一致したときだけ、シート1・2・4の読み取り、または
 *   シート1・2（1〜19列目）の更新（上書き）を行います。シート4は書き込みません。
 * ・安全のため、空データ（0件）による書き込み上書きは拒否されます。
 *
 * 【重要】下の2つを必ずご自身のものに書き換えてから保存・デプロイしてください。
 * ※より安全な方法として、GASの「プロジェクトの設定 → スクリプト プロパティ」に
 *   TARGET_SPREADSHEET_ID と BRIDGE_PASSPHRASE を登録すれば、コードに直接書かずに使えます。
 * ====================================================================
 */

const TARGET_SPREADSHEET = 'ここにスプレッドシートのURLまたはIDを入れてください';
const BRIDGE_PASSPHRASE = 'ここに12文字以上の好きな合言葉を入れてください';

const BRIDGE_PLACEHOLDER_PASS_OLD = 'ここに好きな合言葉を入れてください';
const BRIDGE_PLACEHOLDER_PASS_NEW = 'ここに12文字以上の好きな合言葉を入れてください';
const BRIDGE_MIN_PASSPHRASE_LEN = 12;
const BRIDGE_MAX_ROWS_PER_SHEET = 500;
const BRIDGE_MAX_FAIL_ATTEMPTS = 5;
const BRIDGE_LOCK_SECONDS = 600; // 10分
const BRIDGE_FAIL_CACHE_KEY = 'BRIDGE_AUTH_FAIL_COUNT';

function doGet() {
  return ContentService
    .createTextOutput('このURLはブラウザから直接開けません。')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const bodyText = e && e.postData && e.postData.contents ? String(e.postData.contents) : '{}';
    let req = {};
    try {
      req = JSON.parse(bodyText);
    } catch (parseErr) {
      return bridge_jsonResponse({ ok: false, error: 'リクエストの形式が正しくありません。' });
    }

    const configuredPass = bridge_getConfiguredPassphrase();
    if (
      !configuredPass ||
      configuredPass === BRIDGE_PLACEHOLDER_PASS_OLD ||
      configuredPass === BRIDGE_PLACEHOLDER_PASS_NEW
    ) {
      return bridge_jsonResponse({
        ok: false,
        error: 'GAS側の合言葉がまだ初期値のままです。BRIDGE_PASSPHRASE を12文字以上の好きな文字に書き換えてから再デプロイしてください。'
      });
    }

    if (configuredPass.length < BRIDGE_MIN_PASSPHRASE_LEN) {
      return bridge_jsonResponse({
        ok: false,
        error: '合言葉は12文字以上の推測されにくい文字にしてから再デプロイしてください。'
      });
    }

    const cache = CacheService.getScriptCache();
    const failCount = Number(cache.get(BRIDGE_FAIL_CACHE_KEY) || '0');
    if (failCount >= BRIDGE_MAX_FAIL_ATTEMPTS) {
      return bridge_jsonResponse({
        ok: false,
        error: '試行回数が上限を超えました。10分ほど待ってから再度お試しください。'
      });
    }

    const token = req && req.token !== undefined && req.token !== null ? String(req.token).trim() : '';
    if (!token || !bridge_constantTimeEquals(token, configuredPass)) {
      cache.put(BRIDGE_FAIL_CACHE_KEY, String(failCount + 1), BRIDGE_LOCK_SECONDS);
      return bridge_jsonResponse({ ok: false, error: '合言葉が一致しません。' });
    }

    cache.remove(BRIDGE_FAIL_CACHE_KEY);

    const spreadsheetId = bridge_getConfiguredSpreadsheetId();
    if (!spreadsheetId) {
      return bridge_jsonResponse({
        ok: false,
        error: 'スプレッドシートのURLまたはIDがまだ初期値のままです。TARGET_SPREADSHEET を書き換えてから再デプロイしてください。'
      });
    }

    const ss = SpreadsheetApp.openById(spreadsheetId);
    const action = req && req.action === 'write' ? 'write' : 'read';

    if (action === 'write') {
      const sheetsData = req && req.sheetsData && typeof req.sheetsData === 'object' ? req.sheetsData : {};
      const written = {};

      if (sheetsData.held !== undefined) {
        if (!Array.isArray(sheetsData.held) || sheetsData.held.length === 0) {
          return bridge_jsonResponse({
            ok: false,
            error: '安全のため、空のデータ（0件）でスプレッドシートを上書きすることはできません。'
          });
        }
        if (sheetsData.held.length > BRIDGE_MAX_ROWS_PER_SHEET) {
          return bridge_jsonResponse({
            ok: false,
            error: '送信件数が上限（' + BRIDGE_MAX_ROWS_PER_SHEET + '件）を超えています。'
          });
        }
        const heldSheet = ss.getSheets()[0];
        if (!heldSheet) {
          return bridge_jsonResponse({ ok: false, error: 'シート1（保有銘柄）が見つかりませんでした。' });
        }
        written.held = bridge_writeSheetRows(heldSheet, sheetsData.held);
      }

      if (sheetsData.watch !== undefined) {
        if (!Array.isArray(sheetsData.watch) || sheetsData.watch.length === 0) {
          return bridge_jsonResponse({
            ok: false,
            error: '安全のため、空のデータ（0件）でスプレッドシートを上書きすることはできません。'
          });
        }
        if (sheetsData.watch.length > BRIDGE_MAX_ROWS_PER_SHEET) {
          return bridge_jsonResponse({
            ok: false,
            error: '送信件数が上限（' + BRIDGE_MAX_ROWS_PER_SHEET + '件）を超えています。'
          });
        }
        const watchSheet = ss.getSheetByName('シート2');
        if (!watchSheet) {
          return bridge_jsonResponse({ ok: false, error: '「シート2」（購入検討）が見つかりませんでした。' });
        }
        written.watch = bridge_writeSheetRows(watchSheet, sheetsData.watch);
      }

      return bridge_jsonResponse({
        ok: true,
        action: 'write',
        written: written
      });
    }

    const requested = Array.isArray(req.sheets) && req.sheets.length > 0
      ? req.sheets
      : ['held', 'watch', 'recommended'];

    const result = { ok: true, action: 'read' };

    if (requested.indexOf('held') !== -1) {
      const heldSheet = ss.getSheets()[0];
      result.held = bridge_readSheetRows(heldSheet);
    }
    if (requested.indexOf('watch') !== -1) {
      const watchSheet = ss.getSheetByName('シート2');
      result.watch = bridge_readSheetRows(watchSheet);
    }
    if (requested.indexOf('recommended') !== -1) {
      const recSheet = ss.getSheetByName('シート4');
      result.recommended = bridge_readSheetRows(recSheet);
    }

    return bridge_jsonResponse(result);
  } catch (err) {
    console.error(err);
    return bridge_jsonResponse({
      ok: false,
      error: 'スプレッドシートの処理中にエラーが発生しました。設定やシート名を確認してください。'
    });
  }
}

function bridge_constantTimeEquals(a, b) {
  const hashA = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(a), Utilities.Charset.UTF_8);
  const hashB = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(b), Utilities.Charset.UTF_8);
  let diff = hashA.length ^ hashB.length;
  const len = Math.min(hashA.length, hashB.length);
  for (let i = 0; i < len; i++) {
    diff |= (hashA[i] & 0xff) ^ (hashB[i] & 0xff);
  }
  return diff === 0;
}

function bridge_getConfiguredSpreadsheetId() {
  let raw = '';
  try {
    const prop = PropertiesService.getScriptProperties().getProperty('TARGET_SPREADSHEET_ID');
    if (prop && String(prop).trim()) {
      raw = String(prop).trim();
    }
  } catch (e) {
    // PropertiesService 読取失敗時は定数を使用
  }
  if (!raw) {
    raw = String(TARGET_SPREADSHEET || '').trim();
  }
  if (!raw || raw === 'ここにスプレッドシートのURLまたはIDを入れてください') {
    return '';
  }
  const match = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return raw;
}

function bridge_getConfiguredPassphrase() {
  try {
    const prop = PropertiesService.getScriptProperties().getProperty('BRIDGE_PASSPHRASE');
    if (prop && String(prop).trim()) {
      return String(prop).trim();
    }
  } catch (e) {
    // PropertiesService 読取失敗時は定数を使用
  }
  return String(BRIDGE_PASSPHRASE || '').trim();
}

function bridge_readSheetRows(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const maxCols = Math.max(19, sheet.getLastColumn());
  const readCount = Math.min(lastRow - 1, BRIDGE_MAX_ROWS_PER_SHEET);
  const values = sheet.getRange(2, 1, readCount, Math.min(maxCols, 19)).getValues();
  const rows = [];

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const symbolStr = bridge_formatCellSymbol(r[1]);
    if (!symbolStr) continue;

    rows.push({
      type: bridge_cleanText(r[0]),
      symbol: symbolStr,
      name: bridge_cleanText(r[2]),
      account: bridge_cleanText(r[3]),
      shares: bridge_toNumberOrZero(r[4]),
      sharesUnit: bridge_cleanText(r[5]) || '株',
      avgPrice: bridge_toNumberOrZero(r[6]),
      priceUnit: bridge_cleanText(r[7]),
      dividend: bridge_toNumberOrZero(r[8]),
      isTarget: bridge_cleanText(r[9]) === '○',
      memo: bridge_cleanText(r[10]),
      probeLow: bridge_toOptionalPositive(r[11]),
      probeHigh: bridge_toOptionalPositive(r[12]),
      coreLow: bridge_toOptionalPositive(r[13]),
      coreHigh: bridge_toOptionalPositive(r[14]),
      strategyFloors: bridge_cleanText(r[15]),
      sector: bridge_cleanText(r[16]),
      purchaseDate: bridge_formatDate(r[17]),
      exitPrice: bridge_toOptionalPositive(r[18])
    });
  }

  return rows;
}

function bridge_writeSheetRows(sheet, rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Empty rows rejected');
  }

  const values = [];
  const count = Math.min(rows.length, BRIDGE_MAX_ROWS_PER_SHEET);
  for (let i = 0; i < count; i++) {
    const item = rows[i] || {};
    values.push([
      bridge_safeSheetText(item.type),
      bridge_safeSheetText(item.symbol),
      bridge_safeSheetText(item.name),
      bridge_safeSheetText(item.account),
      bridge_toNumberOrZero(item.shares),
      bridge_safeSheetText(item.sharesUnit || '株'),
      bridge_toNumberOrZero(item.avgPrice),
      bridge_safeSheetText(item.priceUnit),
      bridge_toNumberOrZero(item.dividend),
      item.isTarget === true || item.isTarget === '○' ? '○' : '',
      bridge_safeSheetText(item.memo),
      bridge_toOptionalPositive(item.probeLow) || '',
      bridge_toOptionalPositive(item.probeHigh) || '',
      bridge_toOptionalPositive(item.coreLow) || '',
      bridge_toOptionalPositive(item.coreHigh) || '',
      bridge_safeSheetText(item.strategyFloors),
      bridge_safeSheetText(item.sector),
      bridge_safeSheetText(item.purchaseDate),
      bridge_toOptionalPositive(item.exitPrice) || ''
    ]);
  }

  // 先に新しいデータを書き込み、余った下の行だけを消す（途中失敗による全消去を防止）
  sheet.getRange(2, 1, values.length, 19).setValues(values);

  const lastRow = sheet.getLastRow();
  const newLastRow = 1 + values.length;
  if (lastRow > newLastRow) {
    sheet.getRange(newLastRow + 1, 1, lastRow - newLastRow, 19).clearContent();
  }

  return values.length;
}

function bridge_safeSheetText(val) {
  if (val === null || val === undefined) return '';
  const rawStr = String(val);
  if (!rawStr.trim()) return '';
  if (/^\s*[=+\-@\t\r\n]/.test(rawStr)) {
    return "'" + rawStr.trim();
  }
  return rawStr.trim();
}

function bridge_cleanText(val) {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function bridge_formatCellSymbol(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && isFinite(val)) {
    return String(Math.round(val));
  }
  return String(val).trim().replace(/\.0$/, '');
}

function bridge_toNumberOrZero(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  const cleaned = String(val || '').replace(/[,¥￥$円\s]/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return isFinite(n) ? n : 0;
}

function bridge_toOptionalPositive(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = bridge_toNumberOrZero(val);
  return n > 0 ? n : null;
}

function bridge_formatDate(val) {
  if (val === '' || val === null || val === undefined) return '';
  if (val instanceof Date || Object.prototype.toString.call(val) === '[object Date]') {
    if (isNaN(val.getTime())) return '';
    return Utilities.formatDate(val, 'JST', 'yyyy-MM-dd');
  }
  if (typeof val === 'number' && isFinite(val) && val > 20000 && val < 80000) {
    // スプレッドシートのシリアル日付対策
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const d = new Date(epoch.getTime() + Math.round(val) * 86400000);
    return Utilities.formatDate(d, 'JST', 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function bridge_jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
