/**
 * 애드업 뉴스레터 개별 발송 스크립트
 * - 스프레드시트 '발송대상' 명단을 읽어 1명씩 받는사람(To)에 넣어 따로 보냅니다.
 * - HTML 안의 이미지(data:image)는 메일 첨부형 인라인 이미지로 바꿔서 바로 보이게 합니다.
 * - 발송 결과를 시트 I열(발송결과)·J열(발송시각)에 기록합니다. 이미 보낸 사람은 다시 보내지 않습니다.
 * - 실제 발송(sendAll·자동 예약)은 한국 시간 오전 8시 ~ 오후 7시 사이에만 합니다. 테스트 발송(sendTest)은 시간 제한이 없습니다.
 *
 * 사용 순서
 *   1) sendTest 실행 → 테스트 주소(구분='test')에게만 발송 → 메일 확인
 *   2) sendAll 실행 → 나머지 전원에게 발송 (하루 한도를 넘으면 다음 날 다시 실행)
 *      또는 startAutoSend 실행 → 매일 오전 8시대에 자동으로 이어서 발송, 다 보내면 자동 종료
 */

// ===================== 설정 =====================
const SHEET_ID     = '1HaFkM7_1zB2GR00DKhk8c60VQjnc2jqKMdMgt71_nCs'; // 메일_발송대상(거래 광고주)_20261130
const SHEET_NAME   = '발송대상';
const HTML_FILE_ID = '1Cr4uUKPbNXwSRH52Usq03joDg6P5yJcz';           // 12월1주차_LMS특집_최종_발송용_경량.html (이미지=드라이브 주소, 첨부 없음)
const FROM_ADDRESS = 'addup@addup.kr'; // 보내는 사람 주소. Gmail '다른 주소에서 메일 보내기'에 등록돼 있어야 함. 비우면('') 로그인한 계정 주소로 발송
const SUBJECT      = '(광고) [애드업] 직방·호갱노노 LMS, 대체 뭔데? 핵심만 알려드림';
const SENDER_NAME  = '애드업';
const DELAY_MS     = 1500;   // 한 통 보낸 뒤 쉬는 시간(ms). 너무 빠르게 보내지 않도록.
const TIMEZONE     = 'Asia/Seoul';
const SEND_START_HOUR = 8;   // 이 시각부터 발송 (오전 8시)
const SEND_END_HOUR   = 19;  // 이 시각 전까지만 발송 (오후 7시) — 7시가 되면 보내던 중이어도 멈춤
// =================================================

// 시트 열 위치 (1부터 시작)
const COL = { ID: 1, NAME: 2, EMAIL: 5, OPTOUT: 6, TYPE: 7, RESULT: 9, SENTAT: 10 };

/** 테스트 주소(구분='test')에게만 보낸다 */
function sendTest() { sendNewsletter_(true); }

/** 아직 발송완료가 아닌 전원에게 보낸다 */
function sendAll() {
  const ui = safeUi_();
  if (ui) {
    const r = ui.alert('전체 발송', '발송완료가 아닌 전원에게 메일을 보냅니다. 진행할까요?', ui.ButtonSet.YES_NO);
    if (r !== ui.Button.YES) return;
  }
  sendNewsletter_(false);
}

/**
 * (선택) 자동 예약 켜기: 매일 오전 8시대에 sendAll 을 자동 실행해, 다 보낼 때까지 이어서 발송한다.
 * 하루 한도(개인 Gmail 100명) 때문에 이틀에 걸쳐 보내야 할 때 편하다. 다 보내면 예약은 스스로 꺼진다.
 */
function startAutoSend() {
  stopAutoSend();
  ScriptApp.newTrigger('autoSendRun').timeBased().everyDays(1).atHour(SEND_START_HOUR).inTimezone(TIMEZONE).create();
  Logger.log(`자동 예약을 켰어요. 매일 ${SEND_START_HOUR}시대에 남은 사람에게 이어서 보냅니다.`);
}

/** 자동 예약 끄기 */
function stopAutoSend() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'autoSendRun')
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/** 자동 예약이 실행하는 함수 (직접 실행하지 않아도 됨) */
function autoSendRun() {
  const pending = sendNewsletter_(false);
  if (pending === 0) { stopAutoSend(); Logger.log('모두 보내서 자동 예약을 껐어요.'); }
}

/** 발송 결과(I·J열)를 비운다 — 다시 처음부터 보내야 할 때만 사용 */
function resetLog() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, COL.RESULT, last - 1, 2).clearContent();
}

// ------------------------------------------------------------

/** 지금이 발송 가능 시간(한국 시간 8시~19시 전)인지 */
function inSendWindow_() {
  const h = Number(Utilities.formatDate(new Date(), TIMEZONE, 'H'));
  return h >= SEND_START_HOUR && h < SEND_END_HOUR;
}

/** 발송하고, 아직 못 보낸 인원 수를 돌려준다 */
function sendNewsletter_(testOnly) {
  if (!testOnly && !inSendWindow_()) {             // 테스트 발송은 시간 제한 없음
    const now = Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm');
    throw new Error(`지금(${now})은 발송 시간이 아니에요. 오전 ${SEND_START_HOUR}시 ~ 오후 ${SEND_END_HOUR - 12}시 사이에 실행해 주세요.`);
  }
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
  if (!sh) throw new Error(`'${SHEET_NAME}' 시트를 찾을 수 없어요.`);
  sh.getRange(1, COL.RESULT, 1, 2).setValues([['발송결과', '발송시각']]).setFontWeight('bold');

  const { html, inlineImages } = buildMail_();
  if (FROM_ADDRESS && GmailApp.getAliases().indexOf(FROM_ADDRESS) === -1) {
    throw new Error(`'${FROM_ADDRESS}'가 이 계정의 보내는 주소(별칭)에 없어요. Gmail 설정 > 계정 > '다른 주소에서 메일 보내기'를 확인하거나, FROM_ADDRESS 를 '' 로 비워 주세요.`);
  }
  const plain = '이 메일은 HTML 형식입니다. 메일 프로그램에서 HTML 보기를 켜 주세요.';

  const last = sh.getLastRow();
  if (last < 2) return 0;
  const rows = sh.getRange(2, 1, last - 1, COL.SENTAT).getValues();

  // 보낼 대상 고르기
  const targets = [];
  const seen = new Set();
  rows.forEach((r, i) => {
    const email  = String(r[COL.EMAIL - 1]).trim();
    const optout = String(r[COL.OPTOUT - 1]).trim();
    const type   = String(r[COL.TYPE - 1]).trim().toLowerCase();
    const result = String(r[COL.RESULT - 1]).trim();
    if (!email) return;
    if (testOnly && type !== 'test') return;
    if (optout) return;                          // 수신거부 표시된 사람 제외
    if (result) return;                          // 이미 보냈거나 오류가 기록된 사람 제외 (오류 건은 I열을 지우면 다시 보냄)
    const key = email.toLowerCase();
    if (seen.has(key)) return;                   // 같은 주소 중복 제외
    seen.add(key);
    targets.push({ row: i + 2, email });
  });

  const total = targets.length;
  const quota = MailApp.getRemainingDailyQuota();
  Logger.log(`보낼 대상 ${total}명 / 오늘 남은 발송 한도 ${quota}명`);
  if (total === 0) { Logger.log('보낼 대상이 없어요.'); return 0; }
  if (quota <= 0) {
    Logger.log('오늘 발송 한도를 다 썼어요. 내일 sendAll 을 다시 실행하면 남은 사람에게 이어서 보냅니다.');
    return total;
  }
  if (targets.length > quota) {
    Logger.log(`오늘은 한도만큼 ${quota}명까지만 보내고, 남은 ${targets.length - quota}명은 내일 sendAll 을 다시 실행해서 보내 주세요.`);
    targets.length = quota;
  }

  const started = Date.now();
  let ok = 0, fail = 0;
  for (const t of targets) {
    // Apps Script 실행 시간 제한(6분)에 걸리기 전에 멈춘다 → 다시 실행하면 이어서 보냄
    if (Date.now() - started > 5 * 60 * 1000) {
      Logger.log('실행 시간 제한이 가까워 멈췄어요. sendAll 을 한 번 더 실행하면 이어서 보냅니다.');
      break;
    }
    if (!testOnly && !inSendWindow_()) {
      Logger.log(`오후 ${SEND_END_HOUR - 12}시가 되어 발송을 멈췄어요. 내일 오전 ${SEND_START_HOUR}시 이후 sendAll 을 다시 실행하면 이어서 보냅니다.`);
      break;
    }
    const cell = sh.getRange(t.row, COL.RESULT, 1, 2);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email)) {
      cell.setValues([['오류: 이메일 형식', new Date()]]); fail++; continue;
    }
    try {
      const opts = { htmlBody: html, inlineImages: inlineImages, name: SENDER_NAME };
      if (FROM_ADDRESS) opts.from = FROM_ADDRESS;
      GmailApp.sendEmail(t.email, SUBJECT, plain, opts);
      cell.setValues([['발송완료', new Date()]]); ok++;
    } catch (e) {
      cell.setValues([['오류: ' + e.message, new Date()]]); fail++;
    }
    SpreadsheetApp.flush();
    Utilities.sleep(DELAY_MS);
  }
  const pending = total - ok - fail;
  Logger.log(`완료: 성공 ${ok}건, 실패 ${fail}건, 남은 인원 ${pending}명`);
  return pending;
}

/** HTML 파일을 읽어 data:image 를 cid 인라인 이미지로 바꾼다 */
function buildMail_() {
  if (!HTML_FILE_ID || HTML_FILE_ID.indexOf('여기에') === 0) {
    throw new Error('HTML_FILE_ID 를 먼저 채워 주세요. (드라이브에 올린 최종 HTML 파일의 ID)');
  }
  let html = DriveApp.getFileById(HTML_FILE_ID).getBlob().getDataAsString('UTF-8');
  const inlineImages = {};
  let n = 0;
  html = html.replace(/src="data:(image\/[a-zA-Z+.-]+);base64,([^"]+)"/g, (m, mime, b64) => {
    n++;
    const ext = mime.split('/')[1].replace('jpeg', 'jpg').replace('+xml', '');
    const key = 'img' + n;
    inlineImages[key] = Utilities.newBlob(Utilities.base64Decode(b64), mime, `${key}.${ext}`);
    return `src="cid:${key}"`;
  });
  // 이모지 등 특수 문자를 HTML 코드(&#x...;)로 바꾼다 → 일부 웹메일에서 ������ 로 깨지는 것 방지
  let e = 0;
  html = html.replace(/[\u{10000}-\u{10FFFF}]/gu, ch => { e++; return '&#x' + ch.codePointAt(0).toString(16).toUpperCase() + ';'; });
  Logger.log(`이미지 ${n}개를 인라인 이미지로, 이모지 ${e}개를 안전한 코드로 변환했어요.`);
  return { html, inlineImages };
}

function safeUi_() {
  try { return SpreadsheetApp.getUi(); } catch (e) { return null; }
}
