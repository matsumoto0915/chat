/**
 * 設定値
 */
const MASTER_SHEET_ID = '1YvmVZLsUclmen_23sJWlcjvcxTmViyZFhxJUPtF1B2E';

/**
 * Firestore 認証情報を PropertiesService から取得
 */
function getFirestoreConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    projectId: props.getProperty('FIRESTORE_PROJECT_ID'),
    clientEmail: props.getProperty('FIRESTORE_CLIENT_EMAIL'),
    privateKey: props.getProperty('FIRESTORE_PRIVATE_KEY').split('\\n').join('\n')
  };
}


/**
 * スプレッドシートを開いた時にメニューを追加
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🔥 Firestore同期')
    .addItem('すべてのデータを同期', 'syncAllToFirestore')
    .addItem('HPコンテンツ取得', 'showHpContentDialog')
    .addItem('ログページ設定', 'showLogPageSettingsDialog')
    .addItem('接続テスト', 'testFirestoreConnection')
    .addToUi();
}


/**
 * 接続テスト用関数
 */
function testFirestoreConnection() {
  try {
    const db = getFirestore();
    db.createDocument('test_collection/test_doc', { message: 'Hello Firestore!', timestamp: new Date().toISOString() });
    SpreadsheetApp.getUi().alert('接続成功！Firestoreを確認してください。');
  } catch (e) {
    SpreadsheetApp.getUi().alert('接続失敗: ' + e.message);
  }
}

/**
 * Webアプリのエントリポイント
 */
function doGet(e) {
  // ログ閲覧ページモード
  if (e.parameter.mode === 'log') {
    var logToken = e.parameter.token || '';
    if (!logToken || !resolveToken(logToken)) {
      return HtmlService.createHtmlOutput('<h2>ページが見つかりません</h2>').setTitle('Error');
    }
    var logTemplate = HtmlService.createTemplateFromFile('ChatLog');
    logTemplate.token = logToken;
    return logTemplate.evaluate().setTitle('チャットログ').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  const clientId = e.parameter.id;
  const userMsg = e.parameter.msg;
  const recaptchaToken = e.parameter.token;

  if (!clientId) return ContentService.createTextOutput("エラー: IDが指定されていません。").setMimeType(ContentService.MimeType.TEXT);

  const config = getFirestoreConfigDoc(clientId);
  if (!config) return ContentService.createTextOutput("エラー: 設定が見つかりません。同期を実行してください。").setMimeType(ContentService.MimeType.TEXT);

  // A. チャット返答モード
  if (userMsg) {
    try {
      if (config.recaptchaSecretKey) {
        if (!recaptchaToken || !verifyRecaptcha(recaptchaToken, config.recaptchaSecretKey)) {
          return ContentService.createTextOutput("エラー: 不正なアクセスと判定されました。").setMimeType(ContentService.MimeType.TEXT);
        }
      }
      incrementChatCountFirestore(clientId);
      let answer = searchFAQFirestore(clientId, userMsg);
      let source = 'faq';
      if (!answer) { answer = callGemini(userMsg, config); source = 'gemini'; }
      saveChatLog(clientId, userMsg, answer, source);
      return ContentService.createTextOutput(answer).setMimeType(ContentService.MimeType.TEXT);
    } catch (err) {
      return ContentService.createTextOutput("DEBUG: " + err.message).setMimeType(ContentService.MimeType.TEXT);
    }
  }

  // B. ウィジェット配信モード
  const template = HtmlService.createTemplateFromFile('Widget');
  template.config = JSON.stringify(config);
  const htmlContent = template.evaluate().getContent();
  const gasUrl = ScriptApp.getService().getUrl();

  const js = "(function(){\n" +
    "if(document.getElementById('gemini-chat-container'))return;\n" +
    "var div=document.createElement('div'); div.id='gemini-chat-container'; div.textContent=''; document.body.appendChild(div);\n" +
    "div.insertAdjacentHTML('afterbegin'," + JSON.stringify(htmlContent) + ");\n" +
    "if(" + (!!config.recaptchaSiteKey) + ") {\n" +
    "  var script=document.createElement('script'); script.src='https://www.google.com/recaptcha/api.js?render=" + config.recaptchaSiteKey + "'; document.head.appendChild(script);\n" +
    "}\n" +
    "var btn=document.getElementById('chat-toggle-btn'); var win=document.getElementById('chat-window');\n" +
    "btn.onclick=function(){win.style.display=win.style.display==='none'?'flex':'none';};\n" +
    "var sBtn=document.getElementById('chat-send-btn'); var input=document.getElementById('chat-user-input'); var msgs=document.getElementById('chat-messages');\n" +
    "function addMsg(t,r){var d=document.createElement('div');d.className='msg '+r;d.textContent=t;msgs.appendChild(d);msgs.scrollTop=msgs.scrollHeight;}\n" +
    "sBtn.onclick=async function(){\n" +
    "  var m=input.value.trim(); if(!m)return;\n" +
    "  addMsg(m,'user'); input.value='';\n" +
    "  var l=document.createElement('div'); l.className='msg ai'; l.textContent='考え中...'; msgs.appendChild(l);\n" +
    "  var token = '';\n" +
    "  if(" + (!!config.recaptchaSiteKey) + ") {\n" +
    "    try {\n" +
    "      token = await new Promise(function(resolve){ grecaptcha.ready(function(){ grecaptcha.execute('" + config.recaptchaSiteKey + "', {action: 'submit'}).then(resolve); }); });\n" +
    "    } catch(e) { console.error('reCAPTCHA error', e); }\n" +
    "  }\n" +
    "  try {\n" +
    "    var r=await fetch('" + gasUrl + "?id=" + clientId + "&msg='+encodeURIComponent(m)+'&token='+token);\n" +
    "    var t=await r.text(); msgs.removeChild(l); addMsg(t,'ai');\n" +
    "  } catch(e) { msgs.removeChild(l); addMsg('エラー','ai'); }\n" +
    "};\n" +
    "input.onkeypress=function(e){if(e.key==='Enter')sBtn.click();};\n" +
    "})();";
  return ContentService.createTextOutput(js).setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function verifyRecaptcha(token, secretKey) {
  const url = "https://www.google.com/recaptcha/api/siteverify";
  const resp = UrlFetchApp.fetch(url, {
    method: "post",
    payload: { secret: secretKey, response: token }
  });
  const result = JSON.parse(resp.getContentText());
  return result.success && result.score >= 0.5;
}

// --- Firestore 連携ロジック ---

function getFirestoreConfigDoc(clientId) {
  const db = getFirestore();
  const doc = db.getDocument('configs/' + clientId);
  return doc ? doc.fields : null;
}

function searchFAQFirestore(clientId, query) {
  const db = getFirestore();
  const items = db.getDocuments('faqs/' + clientId + '/items');
  if (!items || items.length === 0) return null;
  const queryLower = query.toLowerCase();
  const scored = items.map(item => {
    const f = item.fields;
    let score = 0;
    const keywords = (f.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
    keywords.forEach(kw => {
      if (queryLower.includes(kw.toLowerCase())) score += 2;
    });
    if (f.question && queryLower.includes(f.question.toLowerCase())) score += 3;
    return { answer: f.answer, score: score };
  }).filter(s => s.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.length > 0 ? scored[0].answer : null;
}

function incrementChatCountFirestore(clientId) {
  const db = getFirestore();
  const counterPath = 'analytics/' + clientId;
  const doc = db.getDocument(counterPath);
  const now = new Date();
  const yearMonth = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0');
  if (doc) {
    const newTotal = (Number(doc.fields.totalCount) || 0) + 1;
    const newMonthly = (Number(doc.fields['count_' + yearMonth]) || 0) + 1;
    const updated = Object.assign({}, doc.fields);
    updated.totalCount = newTotal;
    updated['count_' + yearMonth] = newMonthly;
    updated.lastChat = now.toISOString();
    db.createDocument(counterPath, updated);
  } else {
    const fields = { totalCount: 1, lastChat: now.toISOString() };
    fields['count_' + yearMonth] = 1;
    db.createDocument(counterPath, fields);
  }
}

/**
 * チャットログをFirestoreに保存
 */
function saveChatLog(clientId, question, answer, source) {
  const db = getFirestore();
  const now = new Date();
  const logId = 'log_' + now.getTime();
  db.createDocument('chatlogs/' + clientId + '/items/' + logId, {
    question: question,
    answer: answer,
    timestamp: now.toISOString(),
    source: source || 'unknown'
  });
}

function syncAllToFirestore() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const masterSheet = ss.getSheetByName('Master');
  if (!masterSheet) return;
  const masterData = masterSheet.getDataRange().getValues();
  const db = getFirestore();

  masterData.slice(1).forEach(row => {
    const clientId = String(row[0]).trim();
    if (!clientId) return;

    let logoUrl = row[5] ? String(row[5]).trim() : null;
    if (logoUrl && logoUrl.includes('drive.google.com')) {
      const fileId = logoUrl.match(/[-\w]{25,}/);
      if (fileId) logoUrl = "https://drive.google.com/uc?export=view&id=" + fileId[0];
    }

    const config = {
      id: clientId,
      name: row[1],
      hpUrl: row[2],
      sheetId: row[3],
      color: row[4] || '#007bff',
      logo: logoUrl || '',
      apiKey: String(row[6]).trim(),
      btnText: row[8] || 'チャットで質問する',
      side: (row[9] || 'right').toLowerCase(),
      bottom: row[10] || '20',
      recaptchaSiteKey: row[11] ? String(row[11]).trim() : '',
      recaptchaSecretKey: row[12] ? String(row[12]).trim() : '',
      sideMargin: row[13] || '20'
    };
    db.createDocument('configs/' + clientId, config);

    if (config.sheetId) {
      try {
        const faqSheet = SpreadsheetApp.openById(config.sheetId).getSheetByName('FAQ');
        if (faqSheet) {
          const faqData = faqSheet.getDataRange().getValues();
          faqData.slice(1).forEach((fRow, idx) => {
            if (!fRow[0]) return;
            db.createDocument('faqs/' + clientId + '/items/faq_' + idx, {
              question: String(fRow[0]), answer: String(fRow[1]), keywords: String(fRow[2] || '')
            });
          });
        }
      } catch (e) { console.error("FAQ Sync Error: " + e.message); }
    }
  });
  SpreadsheetApp.getUi().alert('🔥 Firestore への同期が完了しました！');
}

// --- Firestore 認証・通信エンジン ---

function getFirestore() {
  const firestoreConf = getFirestoreConfig_();
  const token = getServiceToken(firestoreConf);
  const baseUrl = 'https://firestore.googleapis.com/v1/projects/' + firestoreConf.projectId + '/databases/(default)/documents/';
  return {
    getDocument: (path) => {
      const resp = UrlFetchApp.fetch(baseUrl + path, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) return null;
      return { fields: parseFirestoreFields(JSON.parse(resp.getContentText()).fields) };
    },
    getDocuments: (path) => {
      const resp = UrlFetchApp.fetch(baseUrl + path, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) return null;
      const data = JSON.parse(resp.getContentText());
      return data.documents ? data.documents.map(doc => ({ fields: parseFirestoreFields(doc.fields) })) : [];
    },
    createDocument: (path, fields) => {
      const url = baseUrl + path + '?updateMask.fieldPaths=' + Object.keys(fields).map(k => encodeURIComponent(k)).join('&updateMask.fieldPaths=');
      const resp = UrlFetchApp.fetch(url, { method: 'patch', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify({ fields: buildFirestoreFields(fields) }), muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) throw new Error("Firestore 書き込み失敗: " + resp.getContentText());
    }
  };
}

function getServiceToken(firestoreConf) {
  const header = JSON.stringify({ alg: "RS256", typ: "JWT" });
  const now = Math.floor(Date.now() / 1000);
  const claim = JSON.stringify({ iss: firestoreConf.clientEmail, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", exp: now + 3600, iat: now });
  const signatureInput = Utilities.base64EncodeWebSafe(header) + "." + Utilities.base64EncodeWebSafe(claim);
  const signature = Utilities.computeRsaSha256Signature(signatureInput, firestoreConf.privateKey);
  const jwt = signatureInput + "." + Utilities.base64EncodeWebSafe(signature);
  const resp = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", { method: "post", payload: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt } });
  return JSON.parse(resp.getContentText()).access_token;
}

function parseFirestoreFields(fields) {
  const res = {};
  for (let k in fields) {
    const v = fields[k];
    if (v.stringValue !== undefined) res[k] = v.stringValue;
    else if (v.integerValue !== undefined) res[k] = Number(v.integerValue);
    else if (v.doubleValue !== undefined) res[k] = Number(v.doubleValue);
    else if (v.booleanValue !== undefined) res[k] = v.booleanValue;
  }
  return res;
}

function buildFirestoreFields(obj) {
  const res = {};
  for (let k in obj) {
    const v = obj[k];
    if (typeof v === 'string') res[k] = { stringValue: v };
    else if (typeof v === 'number') res[k] = { doubleValue: v };
    else if (typeof v === 'boolean') res[k] = { booleanValue: v };
  }
  return res;
}

function getClientList() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const masterSheet = ss.getSheetByName('Master');
  if (!masterSheet) return [];
  const data = masterSheet.getDataRange().getValues();
  return data.slice(1).filter(row => String(row[0]).trim()).map(row => ({
    id: String(row[0]).trim(),
    name: row[1],
    hpUrl: row[2]
  }));
}

function saveHpContent(clientId, content) {
  const db = getFirestore();
  let text = content;
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > 100000) text = text.substring(0, 100000);
  db.createDocument('configs/' + clientId, { hpContent: text });
  return text.length;
}

function showHpContentDialog() {
  const html = HtmlService.createHtmlOutput(
    '<style>' +
    'body { font-family: sans-serif; padding: 15px; }' +
    '.client { border: 1px solid #ddd; border-radius: 8px; padding: 15px; margin-bottom: 15px; }' +
    '.client h3 { margin: 0 0 8px 0; }' +
    '.client .url { color: #666; font-size: 13px; margin-bottom: 10px; }' +
    '.btn { padding: 8px 16px; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; margin-right: 8px; }' +
    '.btn-fetch { background: #4285f4; color: white; }' +
    '.btn-fetch:hover { background: #3367d6; }' +
    '.btn-fetch:disabled { background: #ccc; cursor: not-allowed; }' +
    '.status { margin-top: 8px; font-size: 13px; padding: 6px 10px; border-radius: 4px; display: none; }' +
    '.status.success { display: block; background: #e6f4ea; color: #1e7e34; }' +
    '.status.error { display: block; background: #fce8e6; color: #c5221f; }' +
    '.status.loading { display: block; background: #e8f0fe; color: #1a73e8; }' +
    'textarea { width: 100%; height: 120px; margin-top: 8px; border: 1px solid #ddd; border-radius: 4px; padding: 8px; font-size: 13px; display: none; }' +
    '.manual-link { font-size: 13px; margin-top: 5px; display: none; }' +
    '.manual-link a { color: #1a73e8; }' +
    '</style>' +
    '<h2>HPコンテンツ取得</h2>' +
    '<p style="color:#666; font-size:13px;">各クライアントの「取得」ボタンを押すと、HPのテキストを自動取得してFirestoreに保存します。</p>' +
    '<div id="clients">読み込み中...</div>' +
    '<script>' +
    'google.script.run.withSuccessHandler(function(clients) {' +
    '  var container = document.getElementById("clients");' +
    '  if (!clients || clients.length === 0) { container.textContent = "クライアントが見つかりません。"; return; }' +
    '  container.textContent = "";' +
    '  clients.forEach(function(c) {' +
    '    var div = document.createElement("div"); div.className = "client";' +
    '    var h3 = document.createElement("h3"); h3.textContent = c.name + " (" + c.id + ")"; div.appendChild(h3);' +
    '    var urlDiv = document.createElement("div"); urlDiv.className = "url"; urlDiv.textContent = "URL: " + (c.hpUrl || "未設定"); div.appendChild(urlDiv);' +
    '    if (c.hpUrl) {' +
    '      var btn = document.createElement("button"); btn.className = "btn btn-fetch"; btn.id = "btn-" + c.id; btn.textContent = "取得";' +
    '      btn.setAttribute("data-clientid", c.id); btn.setAttribute("data-url", c.hpUrl);' +
    '      btn.onclick = function(){ fetchHp(this.getAttribute("data-clientid"), this.getAttribute("data-url")); };' +
    '      div.appendChild(btn);' +
    '      var statusDiv = document.createElement("div"); statusDiv.className = "status"; statusDiv.id = "status-" + c.id; div.appendChild(statusDiv);' +
    '      var manualDiv = document.createElement("div"); manualDiv.className = "manual-link"; manualDiv.id = "manual-" + c.id;' +
    '      var manualText = document.createTextNode("自動取得に失敗しました。"); manualDiv.appendChild(manualText);' +
    '      var manualLink = document.createElement("a"); manualLink.href = c.hpUrl; manualLink.target = "_blank"; manualLink.textContent = "HPを開いて"; manualDiv.appendChild(manualLink);' +
    '      manualDiv.appendChild(document.createTextNode("テキストをコピーし、下に貼り付けてください。"));' +
    '      manualDiv.appendChild(document.createElement("br"));' +
    '      var ta = document.createElement("textarea"); ta.id = "textarea-" + c.id; ta.placeholder = "HPのテキストを貼り付け..."; manualDiv.appendChild(ta);' +
    '      var saveBtn = document.createElement("button"); saveBtn.className = "btn btn-fetch"; saveBtn.style.marginTop = "5px"; saveBtn.textContent = "手動で保存";' +
    '      saveBtn.setAttribute("data-clientid", c.id);' +
    '      saveBtn.onclick = function(){ saveManual(this.getAttribute("data-clientid")); };' +
    '      manualDiv.appendChild(saveBtn); div.appendChild(manualDiv);' +
    '    } else {' +
    '      var span = document.createElement("span"); span.style.color = "#999"; span.textContent = "HP URLが未設定です"; div.appendChild(span);' +
    '    }' +
    '    container.appendChild(div);' +
    '  });' +
    '}).getClientList();' +
    'function setStatus(clientId, type, msg) {' +
    '  var el = document.getElementById("status-" + clientId); el.className = "status " + type; el.textContent = msg;' +
    '}' +
    'function fetchHp(clientId, url) {' +
    '  var btn = document.getElementById("btn-" + clientId); btn.disabled = true; btn.textContent = "取得中...";' +
    '  setStatus(clientId, "loading", "HPにアクセスしています...");' +
    '  fetch(url, { mode: "cors" }).then(function(r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })' +
    '  .then(function(html) {' +
    '    html = html.replace(/<script[\\\\s\\\\S]*?<\\\\/script>/gi, ""); html = html.replace(/<style[\\\\s\\\\S]*?<\\\\/style>/gi, "");' +
    '    html = html.replace(/<[^>]+>/g, " "); html = html.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, \'"\').replace(/&#39;/g, "\'");' +
    '    html = html.replace(/\\\\s+/g, " ").trim();' +
    '    if (!html || html.length < 50) throw new Error("コンテンツが少なすぎます");' +
    '    setStatus(clientId, "loading", "Firestoreに保存中...");' +
    '    google.script.run.withSuccessHandler(function(len) { setStatus(clientId, "success", "保存完了！（" + len + "文字）"); btn.textContent = "完了"; })' +
    '    .withFailureHandler(function(e) { setStatus(clientId, "error", "Firestore保存エラー: " + e.message); btn.disabled = false; btn.textContent = "再試行"; })' +
    '    .saveHpContent(clientId, html);' +
    '  }).catch(function(e) {' +
    '    setStatus(clientId, "error", "自動取得失敗（CORS制限の可能性）。下の手動入力をお使いください。");' +
    '    document.getElementById("manual-" + clientId).style.display = "block";' +
    '    document.getElementById("textarea-" + clientId).style.display = "block";' +
    '    btn.disabled = false; btn.textContent = "再試行";' +
    '  });' +
    '}' +
    'function saveManual(clientId) {' +
    '  var text = document.getElementById("textarea-" + clientId).value.trim();' +
    '  if (!text) { alert("テキストを貼り付けてください。"); return; }' +
    '  setStatus(clientId, "loading", "Firestoreに保存中...");' +
    '  google.script.run.withSuccessHandler(function(len) { setStatus(clientId, "success", "保存完了！（" + len + "文字）"); })' +
    '  .withFailureHandler(function(e) { setStatus(clientId, "error", "保存エラー: " + e.message); })' +
    '  .saveHpContent(clientId, text);' +
    '}' +
    '</script>'
  ).setWidth(600).setHeight(500).setTitle('HPコンテンツ取得');
  SpreadsheetApp.getUi().showModalDialog(html, 'HPコンテンツ取得');
}

function callGemini(message, config) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent?key=" + config.apiKey;
  var systemPrompt = 'あなたは「' + config.name + '」のプロフェッショナルなカスタマーサポート担当です。必ず質問された言語と同じ言語で回答してください。';
  if (config.hpContent) {
    systemPrompt += '\n\n以下はホームページの内容です。この情報を最優先の参考資料として回答してください：\n' + config.hpContent;
  } else {
    systemPrompt += '\n参照URL (' + config.hpUrl + ') の情報を元に、正確かつ親切に回答してください。';
  }
  const payload = { contents: [{ parts: [{ text: systemPrompt + '\n\n質問: ' + message }] }] };
  const response = UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
  const res = JSON.parse(response.getContentText());
  if (res.candidates) return res.candidates[0].content.parts[0].text;
  return "AI応答エラー: " + response.getContentText();
}

// --- チャットログ閲覧ページ ---

/**
 * token から clientId を逆引き
 */
function resolveToken(token) {
  const db = getFirestore();
  const doc = db.getDocument('logTokens/' + token);
  return doc ? doc.fields.clientId : null;
}

/**
 * パスワード検証
 */
function verifyLogPagePassword(token, password) {
  const clientId = resolveToken(token);
  if (!clientId) return false;
  const db = getFirestore();
  const config = db.getDocument('configs/' + clientId);
  if (!config || !config.fields.logPagePassword) return false;
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password)
    .map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return hash === config.fields.logPagePassword;
}

/**
 * 月別チャットログ取得
 */
function getChatLogs(token, yearMonth) {
  const clientId = resolveToken(token);
  if (!clientId) return [];
  const db = getFirestore();
  const items = db.getDocuments('chatlogs/' + clientId + '/items');
  if (!items || items.length === 0) return [];
  return items
    .filter(function(item) {
      var ts = item.fields.timestamp || '';
      return ts.substring(0, 7).replace('-', '') === yearMonth;
    })
    .map(function(item) {
      return {
        question: item.fields.question || '',
        answer: item.fields.answer || '',
        timestamp: item.fields.timestamp || '',
        source: item.fields.source || 'unknown'
      };
    })
    .sort(function(a, b) { return a.timestamp > b.timestamp ? -1 : 1; })
    .slice(0, 500);
}

/**
 * 分析データ取得（回数 + 利用可能月リスト）
 */
function getLogAnalytics(token) {
  const clientId = resolveToken(token);
  if (!clientId) return null;
  const db = getFirestore();
  const doc = db.getDocument('analytics/' + clientId);
  if (!doc) return { totalCount: 0, months: [] };
  var fields = doc.fields;
  var months = [];
  for (var key in fields) {
    if (key.indexOf('count_') === 0) {
      months.push(key.replace('count_', ''));
    }
  }
  months.sort().reverse();
  var now = new Date();
  var currentMonth = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0');
  return {
    totalCount: Number(fields.totalCount) || 0,
    currentMonthCount: Number(fields['count_' + currentMonth]) || 0,
    currentMonth: currentMonth,
    months: months
  };
}

/**
 * UUID生成
 */
function generateUUID_() {
  var chars = 'abcdef0123456789';
  var sections = [8, 4, 4, 4, 12];
  return sections.map(function(len) {
    var s = '';
    for (var i = 0; i < len; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }).join('-');
}

/**
 * ログページのクレデンシャル生成（UUID + パスワード設定）
 * 既にtokenがある場合は既存tokenを再利用する
 */
function generateLogPageCredentials(clientId, password) {
  var db = getFirestore();
  var config = db.getDocument('configs/' + clientId);
  var token = (config && config.fields.logPageToken) ? config.fields.logPageToken : null;
  if (!token) {
    token = generateUUID_();
    db.createDocument('logTokens/' + token, { clientId: clientId });
  }
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password)
    .map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  db.createDocument('configs/' + clientId, { logPageToken: token, logPagePassword: hash });
  return token;
}

/**
 * パスワードのみ変更（URLはそのまま）
 */
function updateLogPagePassword(clientId, password) {
  var db = getFirestore();
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password)
    .map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  db.createDocument('configs/' + clientId, { logPagePassword: hash });
}

/**
 * 管理者向け: ログページ設定ダイアログ表示
 */
function showLogPageSettingsDialog() {
  var html = HtmlService.createHtmlOutput(
    '<style>' +
    'body{font-family:sans-serif;padding:15px}' +
    '.client{border:1px solid #ddd;border-radius:8px;padding:15px;margin-bottom:15px}' +
    '.client h3{margin:0 0 8px 0}' +
    'input{padding:6px 10px;border:1px solid #ddd;border-radius:4px;font-size:14px;width:200px}' +
    '.btn{padding:8px 16px;border:none;border-radius:4px;cursor:pointer;font-size:14px;margin-right:8px;background:#4285f4;color:white}' +
    '.btn:hover{background:#3367d6}.btn:disabled{background:#ccc;cursor:not-allowed}' +
    '.result{margin-top:10px;padding:10px;background:#e6f4ea;border-radius:4px;font-size:13px;display:none;word-break:break-all}' +
    '.error{background:#fce8e6;color:#c5221f}' +
    '</style>' +
    '<h2>ログページ設定</h2>' +
    '<p style="color:#666;font-size:13px;">各クライアントにUUIDとパスワードを設定してログ閲覧URLを発行します。</p>' +
    '<div id="clients">読み込み中...</div>' +
    '<script>' +
    'google.script.run.withSuccessHandler(function(clients){' +
    '  var c=document.getElementById("clients");c.textContent="";' +
    '  if(!clients||!clients.length){c.textContent="クライアントが見つかりません。";return;}' +
    '  clients.forEach(function(cl){' +
    '    var div=document.createElement("div");div.className="client";' +
    '    var h3=document.createElement("h3");h3.textContent=cl.name+" ("+cl.id+")";div.appendChild(h3);' +
    '    var label=document.createElement("label");label.textContent="パスワード: ";div.appendChild(label);' +
    '    var inp=document.createElement("input");inp.type="text";inp.id="pw-"+cl.id;inp.placeholder="パスワードを入力";div.appendChild(inp);' +
    '    div.appendChild(document.createElement("br"));div.appendChild(document.createElement("br"));' +
    '    var btn=document.createElement("button");btn.className="btn";btn.id="btn-"+cl.id;btn.textContent="URL発行";' +
    '    btn.setAttribute("data-id",cl.id);btn.onclick=function(){generate(this.getAttribute("data-id"));};div.appendChild(btn);' +
    '    var pwBtn=document.createElement("button");pwBtn.className="btn";pwBtn.style.background="#f9a825";pwBtn.textContent="パスワード変更";' +
    '    pwBtn.setAttribute("data-id",cl.id);pwBtn.onclick=function(){changePw(this.getAttribute("data-id"));};div.appendChild(pwBtn);' +
    '    var res=document.createElement("div");res.className="result";res.id="res-"+cl.id;div.appendChild(res);' +
    '    c.appendChild(div);' +
    '  });' +
    '}).getClientList();' +
    'function generate(cid){' +
    '  var pw=document.getElementById("pw-"+cid).value.trim();' +
    '  if(!pw){alert("パスワードを入力してください。");return;}' +
    '  var btn=document.getElementById("btn-"+cid);btn.disabled=true;btn.textContent="生成中...";' +
    '  google.script.run.withSuccessHandler(function(token){' +
    '    var res=document.getElementById("res-"+cid);' +
    '    res.style.display="block";res.className="result";' +
    '    res.textContent="URL: ' + ScriptApp.getService().getUrl() + '?mode=log&token="+token+"\\nパスワード: "+pw;' +
    '    btn.textContent="発行済み";' +
    '  }).withFailureHandler(function(e){' +
    '    var res=document.getElementById("res-"+cid);' +
    '    res.style.display="block";res.className="result error";res.textContent="エラー: "+e.message;' +
    '    btn.disabled=false;btn.textContent="再試行";' +
    '  }).generateLogPageCredentials(cid,pw);' +
    '}' +
    'function changePw(cid){' +
    '  var pw=document.getElementById("pw-"+cid).value.trim();' +
    '  if(!pw){alert("新しいパスワードを入力してください。");return;}' +
    '  google.script.run.withSuccessHandler(function(){' +
    '    var res=document.getElementById("res-"+cid);' +
    '    res.style.display="block";res.className="result";' +
    '    res.textContent="パスワードを変更しました。";' +
    '  }).withFailureHandler(function(e){' +
    '    var res=document.getElementById("res-"+cid);' +
    '    res.style.display="block";res.className="result error";res.textContent="エラー: "+e.message;' +
    '  }).updateLogPagePassword(cid,pw);' +
    '}' +
    '</script>'
  ).setWidth(600).setHeight(500).setTitle('ログページ設定');
  SpreadsheetApp.getUi().showModalDialog(html, 'ログページ設定');
}
