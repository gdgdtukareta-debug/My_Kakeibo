/**
 * ====================================================================
 * 家計簿アプリ連携用：別プロジェクト専用・双方向ブリッジ (ReadOnlyBridge.gs)
 * ====================================================================
 * 【大切なお知らせ】
 * 既存のFinanceアプリのプロジェクト（Code.gs）には絶対に貼らないでください。
 * 必ず https://script.google.com で「新しいプロジェクト」を作成し、
 * その中のコードをすべて消して、この中身をそのまま貼り付けてください。
 *
 * ・ブラウザでURLを直接開いても資産や画面は一切表示されません。
 * ・合言葉が一致したときだけ、シート1・2・4の読み取り、または
 *   シート1・2（1〜19列目）の更新を行います。シート4は書き込みません。
 *
 * 【重要】下の2つを必ずご自身のものに書き換えてから保存・デプロイしてください。
 * ====================================================================
 */

const TARGET_SPREADSHEET = 'ここにスプレッドシートのURLまたはIDを入れてください';
const BRIDGE_PASSPHRASE = 'ここに好きな合言葉を入れてください';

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
    if (!configuredPass || configuredPass === 'ここに好きな合言葉を入れてください') {
      return bridge_jsonResponse({
        ok: false,
        error: 'GAS側の合言葉がまだ初期値のままです。BRIDGE_PASSPHRASE を好きな文字に書き換えてから再デプロイしてください。'
      });
    }

    const token = req && req.token !== undefined && req.token !== null ? String(req.token).trim() : '';
    if (!token || token !== configuredPass) {
      return bridge_jsonResponse({ ok: false, error: '合言葉が一致しません。' });
    }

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

      if (Array.isArray(sheetsData.held)) {
        const heldSheet = ss.getSheets()[0];
        if (!heldSheet) {
          return bridge_jsonResponse({ ok: false, error: 'シート1（保有銘柄）が見つかりませんでした。' });
        }
        written.held = bridge_writeSheetRows(heldSheet, sheetsData.held);
      }

      if (Array.isArray(sheetsData.watch)) {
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
    return bridge_jsonResponse({
      ok: false,
      error: 'スプレッドシートの処理中にエラーが発生しました: ' + (err && err.message ? err.message : String(err))
    });
  }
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
  const values = sheet.getRange(2, 1, lastRow - 1, Math.min(maxCols, 19)).getValues();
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
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 19).clearContent();
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return 0;
  }

  const values = [];
  for (let i = 0; i < rows.length; i++) {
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

  sheet.getRange(2, 1, values.length, 19).setValues(values);
  return values.length;
}

function bridge_safeSheetText(val) {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  if (!str) return '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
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
