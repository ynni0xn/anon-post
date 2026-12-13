const SUPABASE_URL = 'https://ajczkezrblttltecgycu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_uwZlR0DHBAIczEQvRBCtPw_bJO7HIYI';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// DOM要素
const statusEl = document.getElementById('status-message');
const userBar = document.getElementById('user-bar');
const myIdentityEl = document.getElementById('my-identity');
const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');

const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const authForm = document.getElementById('auth-form');
const authSubmitBtn = document.getElementById('auth-submit-btn');

const sendForm = document.getElementById('send-form');
const inboxList = document.getElementById('inbox-list');
const sentList = document.getElementById('sent-list');

const imageModal = document.getElementById('image-modal');
const previewImg = document.getElementById('preview-img');
const downloadImgBtn = document.getElementById('download-img-btn');

let authMode = 'login';
let currentProfile = { name: '', tag: '' };

function showStatus(msg, type = 'success') {
  statusEl.textContent = msg;
  statusEl.className = `status ${type}`;
  statusEl.classList.remove('hidden');
}

function clearStatus() {
  statusEl.classList.add('hidden');
}

function normalizeTag(raw) {
  const cleaned = raw.trim().replace(/^[#＃]+/, '');
  return cleaned ? `#${cleaned}` : '';
}

function setAuthMode(mode) {
  authMode = mode;
  if (mode === 'login') {
    tabLogin.classList.add('active');
    tabSignup.classList.remove('active');
    authSubmitBtn.textContent = 'login ⋆˙⟡';
  } else {
    tabSignup.classList.add('active');
    tabLogin.classList.remove('active');
    authSubmitBtn.textContent = 'register ⋆˙⟡';
  }
}

async function makeDummyEmail(name, tag) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('HTTPS環境（GitHub Pagesなど）またはlocalhostで開いてください。');
  }
  const raw = `${name.trim()}\0${normalizeTag(tag)}`;
  const bytes = new TextEncoder().encode(raw);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', bytes);
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `u_${hashHex.slice(0, 40)}@anonmsg.example.com`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString('ja-JP');
}

tabLogin.addEventListener('click', () => {
  setAuthMode('login');
  clearStatus();
});

tabSignup.addEventListener('click', () => {
  setAuthMode('signup');
  clearStatus();
});

// ログイン / 新規登録
authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearStatus();

  const name = document.getElementById('auth-name').value.trim();
  const tag = normalizeTag(document.getElementById('auth-tag').value);
  const password = document.getElementById('auth-password').value;

  if (!name || !tag) {
    showStatus('名前とタグを正しく入力してください。', 'error');
    return;
  }

  try {
    const email = await makeDummyEmail(name, tag);

    if (authMode === 'signup') {
      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: { data: { name, tag } },
      });
      if (error) throw error;
      if (data.user && !data.session) {
        showStatus('Supabaseで「Confirm email」をOFFにしてください。', 'error');
        return;
      }
      showStatus(`「${name} ${tag}」で登録しました！`);
      setAuthMode('login');
    } else {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showStatus('ログインしました。');
    }

    authForm.reset();
    await refreshSessionUI();
  } catch (err) {
    const m = err.message || '';
    const msg = m.includes('already registered')
      ? 'その名前とタグの組み合わせは既に登録されています。「login」タブからログインしてください。'
      : m.includes('Email not confirmed')
      ? 'メール未確認状態です。SupabaseでConfirm emailをOFFにしてください。'
      : m.includes('Invalid login')
      ? '名前・タグ、またはパスワードが間違っています。'
      : `エラー: ${m}`;
    showStatus(msg, 'error');
  }
});

// ログアウト
document.getElementById('logout-btn').addEventListener('click', async () => {
  await supabaseClient.auth.signOut();
  currentProfile = { name: '', tag: '' };
  clearStatus();
  setAuthMode('login');
  await refreshSessionUI();
});

// アプリ内タブ切り替え
document.querySelectorAll('.app-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.app-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.target).classList.remove('hidden');

    if (btn.dataset.target === 'inbox-view') loadInbox();
    if (btn.dataset.target === 'sent-view') loadSentHistory();
  });
});

// 匿名メッセージ送信
sendForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearStatus();

  const targetName = document.getElementById('target-name').value.trim();
  const targetTag = normalizeTag(document.getElementById('target-tag').value);
  const content = document.getElementById('message-content').value.trim();

  if (!targetName || !targetTag || !content) {
    showStatus('すべての項目を入力してください。', 'error');
    return;
  }

  const { error } = await supabaseClient.rpc('send_anonymous_message', {
    target_name: targetName,
    target_tag: targetTag,
    message_content: content,
  });

  if (error) {
    showStatus(`送信エラー: ${error.message}`, 'error');
    return;
  }

  sendForm.reset();
  showStatus(`${targetName} (${targetTag}) に送信しました！`);
});

// 受信箱の読み込み
async function loadInbox() {
  inboxList.textContent = '読み込み中...';
  const { data, error } = await supabaseClient
    .from('inbox_messages')
    .select('id, content, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    inboxList.textContent = `読み込みに失敗しました (${error.code || ''}: ${error.message})`;
    return;
  }
  if (data.length === 0) {
    inboxList.textContent = 'まだメッセージはありません。';
    return;
  }

  inboxList.textContent = '';
  data.forEach((item) => {
    const card = createMessageCard({
      metaText: formatDate(item.created_at),
      bodyText: item.content,
      onSaveImage: () => openMessageImageModal(item.content, item.created_at),
      onDelete: async () => {
        await supabaseClient.from('inbox_messages').delete().eq('id', item.id);
        loadInbox();
      },
    });
    inboxList.appendChild(card);
  });
}

// 送信履歴の読み込み
async function loadSentHistory() {
  sentList.textContent = '読み込み中...';
  const { data, error } = await supabaseClient
    .from('sent_histories')
    .select('id, recipient_name, recipient_tag, content, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    sentList.textContent = `読み込みに失敗しました (${error.code || ''}: ${error.message})`;
    return;
  }
  if (data.length === 0) {
    sentList.textContent = '送信履歴はまだありません。';
    return;
  }

  sentList.textContent = '';
  data.forEach((item) => {
    const card = createMessageCard({
      metaText: `to: ${item.recipient_name} ${item.recipient_tag} ｜ ${formatDate(item.created_at)}`,
      bodyText: item.content,
      onDelete: async () => {
        await supabaseClient.from('sent_histories').delete().eq('id', item.id);
        loadSentHistory();
      },
    });
    sentList.appendChild(card);
  });
}

function createMessageCard({ metaText, bodyText, onSaveImage, onDelete }) {
  const card = document.createElement('div');
  card.className = 'card';

  const meta = document.createElement('div');
  meta.className = 'card-meta';

  const metaSpan = document.createElement('span');
  metaSpan.textContent = metaText;

  const actions = document.createElement('div');
  actions.className = 'card-actions';

  if (onSaveImage) {
    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-btn';
    saveBtn.type = 'button';
    saveBtn.textContent = '画像保存';
    saveBtn.addEventListener('click', onSaveImage);
    actions.appendChild(saveBtn);
  }

  const delBtn = document.createElement('button');
  delBtn.className = 'delete-btn';
  delBtn.type = 'button';
  delBtn.textContent = '削除';
  delBtn.addEventListener('click', onDelete);
  actions.appendChild(delBtn);

  meta.appendChild(metaSpan);
  meta.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'card-body';
  body.textContent = bodyText;

  card.appendChild(meta);
  card.appendChild(body);
  return card;
}

// --------------------------------------------------
// 届いたメッセージを切手デザインPNGとして生成する処理
// --------------------------------------------------
function wrapTextLines(ctx, text, maxWidth) {
  const paragraphs = text.split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current !== '') {
        lines.push(current);
        current = ch;
      } else {
        current = test;
      }
    }
    if (current !== '') lines.push(current);
  }
  return lines;
}

async function openMessageImageModal(content, createdAt) {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const W = 900;
  const outerPad = 42;
  const stampPad = 18;
  const cardX = outerPad + stampPad;
  const cardY = outerPad + stampPad;
  const cardW = W - (outerPad + stampPad) * 2;
  const headerH = 58;
  const bodyPadX = 38;
  const bodyPadTop = 40;
  const bodyPadBottom = 38;
  const lineH = 44;
  const footerH = 68;

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  tempCtx.font = '500 26px "Zen Maru Gothic", sans-serif';
  const lines = wrapTextLines(tempCtx, content, cardW - bodyPadX * 2);

  const bodyH = Math.max(170, bodyPadTop + lines.length * lineH + bodyPadBottom);
  const cardH = headerH + bodyH + footerH;
  const H = cardH + (outerPad + stampPad) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. 方眼紙背景
  ctx.fillStyle = '#eef3f8';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#dde6f0';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= W; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 2. 切手台紙（白＋ミシン目点線）
  const sx = outerPad;
  const sy = outerPad;
  const sw = W - outerPad * 2;
  const sh = H - outerPad * 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx, sy, sw, sh);

  ctx.strokeStyle = '#8fa3b9';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 7]);
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.setLineDash([]);

  // 3. 内側メインカード
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 4. ヘッダー帯
  ctx.fillStyle = '#8fa3b9';
  ctx.fillRect(cardX, cardY, cardW, headerH);

  ctx.fillStyle = '#ffffff';
  ctx.font = '23px "DotGothic16", monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ anon-post.com', cardX + 22, cardY + headerH / 2);

  ctx.textAlign = 'right';
  ctx.font = '19px "DotGothic16", monospace';
  ctx.fillText('_  □  ×', cardX + cardW - 22, cardY + headerH / 2);
  ctx.textAlign = 'left';

  // 5. 本文エリア（薄いドット背景）
  ctx.fillStyle = '#e4ecf4';
  for (let dx = cardX + 22; dx < cardX + cardW - 14; dx += 22) {
    for (let dy = cardY + headerH + 22; dy < cardY + headerH + bodyH - 14; dy += 22) {
      ctx.fillRect(dx, dy, 2, 2);
    }
  }

  ctx.fillStyle = '#3c4654';
  ctx.font = '500 26px "Zen Maru Gothic", sans-serif';
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    ctx.fillText(line, cardX + bodyPadX, cardY + headerH + bodyPadTop + i * lineH);
  });

  // 6. フッター帯（ピル型の宛先＋装飾）
  const footerY = cardY + headerH + bodyH;
  ctx.fillStyle = '#f5f8fc';
  ctx.fillRect(cardX, footerY, cardW, footerH);

  ctx.strokeStyle = '#cad7e4';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(cardX, footerY);
  ctx.lineTo(cardX + cardW, footerY);
  ctx.stroke();
  ctx.setLineDash([]);

  const toText = currentProfile.name
    ? `to: ${currentProfile.name} ${currentProfile.tag}`
    : 'to: anonymous';
  ctx.font = '21px "DotGothic16", monospace';
  const pillW = Math.min(cardW - 140, ctx.measureText(toText).width + 34);
  const pillH = 38;
  const pillX = cardX + 22;
  const pillY = footerY + (footerH - pillH) / 2;

  // ピル背景
  ctx.fillStyle = '#e3ecf5';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 999);
  ctx.fill();

  ctx.fillStyle = '#6f849c';
  ctx.textBaseline = 'middle';
  ctx.fillText(toText, pillX + 17, footerY + footerH / 2);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#8fa3b9';
  ctx.font = '19px "DotGothic16", monospace';
  ctx.fillText('☁  ☼  ☆', cardX + cardW - 22, footerY + footerH / 2);
  ctx.textAlign = 'left';

  // 7. 内側カード枠線
  ctx.strokeStyle = '#8fa3b9';
  ctx.lineWidth = 3;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  const dataUrl = canvas.toDataURL('image/png');
  previewImg.src = dataUrl;
  downloadImgBtn.href = dataUrl;
  const dateSlug = new Date(createdAt).toISOString().slice(0, 10);
  downloadImgBtn.download = `message_${dateSlug}.png`;

  imageModal.classList.remove('hidden');
}

function closeImageModal() {
  imageModal.classList.add('hidden');
  previewImg.removeAttribute('src');
}

document.getElementById('modal-close-btn').addEventListener('click', closeImageModal);
document.getElementById('modal-backdrop').addEventListener('click', closeImageModal);

document.getElementById('refresh-inbox-btn').addEventListener('click', loadInbox);
document.getElementById('refresh-sent-btn').addEventListener('click', loadSentHistory);

async function refreshSessionUI() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session) {
    authSection.classList.add('hidden');
    appSection.classList.remove('hidden');
    userBar.classList.remove('hidden');

    const { data: profile, error: profErr } = await supabaseClient
      .from('profiles')
      .select('name, tag')
      .eq('id', session.user.id)
      .single();

    if (profile) {
      currentProfile = profile;
      myIdentityEl.textContent = `${profile.name} ${profile.tag}`;
    } else if (profErr) {
      myIdentityEl.textContent = `(取得エラー: ${profErr.message})`;
    }
    loadInbox();
    loadSentHistory();
  } else {
    authSection.classList.remove('hidden');
    appSection.classList.add('hidden');
    userBar.classList.add('hidden');
    myIdentityEl.textContent = '';
  }
}

refreshSessionUI();
