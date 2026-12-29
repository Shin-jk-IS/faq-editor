/**
 * FAQ 편집기 저장소 (구글 시트)
 * - 시트 탭 faqs / proposals / checks 에 문서를 한 줄씩 저장합니다.
 *   A열: id, B열: 수정 시각, C열부터: 문서 내용(JSON, 길면 여러 칸에 나눠 저장)
 * - 배포: [배포] → [새 배포] → 유형 "웹 앱" → 실행: 나 / 액세스: 모든 사용자
 */
var COLS = ['faqs', 'proposals', 'checks'];
var CHUNK = 45000;

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(['id', 'updatedAt', 'json']); sh.setFrozenRows(1); }
  return sh;
}
function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('rev') || 0); }
function bump_() { var r = rev_() + 1; PropertiesService.getScriptProperties().setProperty('rev', String(r)); return r; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function readCol_(name) {
  var sh = sheet_(name), last = sh.getLastRow(), res = {};
  if (last < 2) return res;
  var w = Math.max(3, sh.getLastColumn());
  var vals = sh.getRange(2, 1, last - 1, w).getValues();
  vals.forEach(function (r) {
    if (!r[0]) return;
    var s = r.slice(2).join('');
    try { res[String(r[0])] = JSON.parse(s); } catch (e) {}
  });
  return res;
}
function rowOf_(sh, id) {
  var last = sh.getLastRow(); if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}
function writeDoc_(name, id, data) {
  var sh = sheet_(name), row = rowOf_(sh, id), s = JSON.stringify(data), parts = [];
  for (var i = 0; i < s.length; i += CHUNK) parts.push(s.slice(i, i + CHUNK));
  if (!parts.length) parts.push('{}');
  var line = [id, new Date()].concat(parts);
  if (!row) row = sh.getLastRow() + 1;
  var w = sh.getLastColumn();
  if (w > 2) sh.getRange(row, 3, 1, w - 2).clearContent();
  sh.getRange(row, 1, 1, line.length).setValues([line]);
}
function deleteDoc_(name, id) { var sh = sheet_(name), row = rowOf_(sh, id); if (row) sh.deleteRow(row); }

function doGet(e) {
  var a = (e && e.parameter && e.parameter.action) || 'all';
  if (a === 'rev') return out_({ ok: true, rev: rev_() });
  var data = {};
  COLS.forEach(function (c) { data[c] = readCol_(c); });
  return out_({ ok: true, rev: rev_(), data: data });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    var ops = body.ops || [];
    var cache = {};
    ops.forEach(function (o) {
      if (COLS.indexOf(o.col) < 0) throw new Error('unknown collection ' + o.col);
      if (o.op === 'set') writeDoc_(o.col, o.id, o.data || {});
      else if (o.op === 'update') {
        if (!cache[o.col]) cache[o.col] = readCol_(o.col);
        var cur = cache[o.col][o.id] || {};
        for (var k in o.data) cur[k] = o.data[k];
        cache[o.col][o.id] = cur;
        writeDoc_(o.col, o.id, cur);
      }
      else if (o.op === 'delete') deleteDoc_(o.col, o.id);
    });
    if (body.importAll) {
      COLS.forEach(function (c) {
        var docs = body.importAll[c] || {};
        Object.keys(docs).forEach(function (id) { writeDoc_(c, id, docs[id]); });
      });
    }
    return out_({ ok: true, rev: bump_() });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}
