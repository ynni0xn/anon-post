const SUPABASE_URL = 'https://ajczkezrblttltecgycu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_uwZlR0DHBAIczEQvRBCtPw_bJO7HIYI';
const VAPID_PUBLIC_KEY = 'BMIkflo_ENBatNWYVEXFF4PH8q-9P3k5_Itf36_yNcEVGLLsMEyJylUCtQlgqHvvyvoBm-Wu0Np03Zp3YKqJODw';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage,
  },
});

const SAVED_NAME_KEY = 'anon_post_saved_name';
const SAVED_TAG_KEY = 'anon_post_saved_tag';
const TOPIC_PAGE_SIZE = 10;

// DOM要素
const statusEl = document.getElementById('status-message');
const winDots = document.getElementById('win-dots');
const openSettingsBtn = document.getElementById('open-settings-btn');
const userBar = document.getElementById('user-bar');
const myIdentityEl = document.getElementById('my-identity');
const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');

const settingsModal = document.getElementById('settings-modal');
const settingsIdentityEl = document.getElementById('settings-identity');
const pushPersonalBtn = document.getElementById('push-personal-btn');
const pushPersonalLabel = document.getElementById('push-personal-label');
const pushTopicBtn = document.getElementById('push-topic-btn');
const pushTopicLabel = document.getElementById('push-topic-label');
const pushStateDescEl = document.getElementById('push-state-desc');
const pwaInstallBtn = document.getElementById('pwa-install-btn');

const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const authForm = document.getElementById('auth-form');
const authNameInput = document.getElementById('auth-name');
const authTagInput = document.getElementById('auth-tag');
const authSubmitBtn = document.getElementById('auth-submit-btn');

const homeView = document.getElementById('home-view');
const messageHubView = document.getElementById('message-hub-view');
const randomView = document.getElementById('random-view');
const topicView = document.getElementById('topic-view');
const homeChatBadge = document.getElementById('home-chat-badge');

const sendForm = document.getElementById('send-form');
const inboxList = document.getElementById('inbox-list');
const sentList = document.getElementById('sent-list');

const topicForm = document.getElementById('topic-form');
const topicContentInput = document.getElementById('topic-content');
const topicList = document.getElementById('topic-list');
const topicPaginationEl = document.getElementById('topic-pagination');
const topicTotalBadge = document.getElementById('topic-total-badge');

const imageModal = document.getElementById('image-modal');
const previewImg = document.getElementById('preview-img');
const downloadImgBtn = document.getElementById('download-img-btn');

const randomLobby = document.getElementById('random-lobby');
const randomRoomPanel = document.getElementById('random-room-panel');
const lobbyIdleControls = document.getElementById('lobby-idle-controls');
const lobbyWaitingControls = document.getElementById('lobby-waiting-controls');
const randomHistoryList = document.getElementById('random-history-list');
const chatTimerEl = document.getElementById('chat-timer');
const chatMessagesEl = document.getElementById('chat-messages');
const chatSendForm = document.getElementById('chat-send-form');
const chatInput = document.getElementById('chat-input');
const endChatBtn = document.getElementById('end-chat-btn');
const backToLobbyBtn = document.getElementById('back-to-lobby-btn');
const chatEndedBanner = document.getElementById('chat-ended-banner');

let authMode = 'login';
let currentUserId = null;
let currentProfile = { name: '', tag: '' };
let deferredInstallPrompt = null;
let pushPrefs = { personal: false, topic: false };
let topicCurrentPage = 1;

let serverTimeOffsetMs = 0;
let isWaitingForMatch = false;
let queuePollTimer = null;
let countdownTimer = null;
let lobbyMatchChannel = null;
let roomChannel = null;
let activeRoom = null;
let renderedChatIds = new Set();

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

function restoreSavedAuthFields() {
  const savedName = localStorage.getItem(SAVED_NAME_KEY);
  const savedTag = localStorage.getItem(SAVED_TAG_KEY);
  if (savedName && !authNameInput.value) authNameInput.value = savedName;
  if (savedTag && !authTagInput.value) authTagInput.value = savedTag.replace(/^#/, '');
}

function setAuthMode(mode) {
  authMode = mode;
  if (mode === 'login') {
    tabLogin.classList.add('active');
    tabSignup.classList.remove('active');
    authSubmitBtn.textContent = 'login ⋆';
  } else {
    tabSignup.classList.add('active');
    tabLogin.classList.remove('active');
    authSubmitBtn.textContent = 'register ⋆';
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

function syncServerOffset(serverNowIso) {
  if (!serverNowIso) return;
  serverTimeOffsetMs = new Date(serverNowIso).getTime() - Date.now();
}

function getServerNowMs() {
  return Date.now() + serverTimeOffsetMs;
}

// --------------------------------------------------
// 設定モーダル ＆ 個別Push通知（自分宛て / 話題提供）
// --------------------------------------------------
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  pwaInstallBtn.classList.remove('hidden');
});

pwaInstallBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  pwaInstallBtn.classList.add('hidden');
});

function openSettingsModal() {
  updatePushButtonUI();
  settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  settingsModal.classList.add('hidden');
}

openSettingsBtn.addEventListener('click', openSettingsModal);
document.getElementById('settings-close-btn').addEventListener('click', closeSettingsModal);
document.getElementById('settings-backdrop').addEventListener('click', closeSettingsModal);

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getSwRegistration() {
  if (!('serviceWorker' in navigator)) return null;
  await navigator.serviceWorker.register('./sw.js', { scope: './' });
  return navigator.serviceWorker.ready;
}

function renderPushToggleButtons() {
  if (pushPrefs.personal) {
    pushPersonalLabel.textContent = 'ON';
    pushPersonalBtn.classList.add('active-notify');
  } else {
    pushPersonalLabel.textContent = 'OFF';
    pushPersonalBtn.classList.remove('active-notify');
  }

  if (pushPrefs.topic) {
    pushTopicLabel.textContent = 'ON';
    pushTopicBtn.classList.add('active-notify');
  } else {
    pushTopicLabel.textContent = 'OFF';
    pushTopicBtn.classList.remove('active-notify');
  }
}

async function updatePushButtonUI() {
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  if (isIos && !isStandalone) {
    pushPrefs = { personal: false, topic: false };
    renderPushToggleButtons();
    pushStateDescEl.textContent = 'iPhoneは下のガイド手順でホーム画面に追加後にONにできます';
    return;
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    pushPrefs = { personal: false, topic: false };
    renderPushToggleButtons();
    pushStateDescEl.textContent = 'このブラウザはPush通知に対応していません';
    return;
  }

  try {
    const reg = await getSwRegistration();
    const sub = await reg.pushManager.getSubscription();
    if (!sub || Notification.permission !== 'granted' || !currentUserId) {
      pushPrefs = { personal: false, topic: false };
      renderPushToggleButtons();
      pushStateDescEl.textContent = '受け取りたい通知をそれぞれON/OFFできます';
      return;
    }

    const { data } = await supabaseClient
      .from('push_subscriptions')
      .select('notify_personal, notify_topic')
      .eq('endpoint', sub.endpoint)
      .eq('user_id', currentUserId)
      .maybeSingle();

    if (data) {
      pushPrefs = {
        personal: Boolean(data.notify_personal),
        topic: Boolean(data.notify_topic),
      };
    } else {
      pushPrefs = { personal: false, topic: false };
    }
    renderPushToggleButtons();
    pushStateDescEl.textContent = '受け取りたい通知をそれぞれON/OFFできます';
  } catch (_) {
    pushPrefs = { personal: false, topic: false };
    renderPushToggleButtons();
  }
}

async function togglePushPref(kind) {
  clearStatus();

  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isIos && !isStandalone) {
    closeSettingsModal();
    showStatus('iPhoneではガイド通り、共有ボタン →「ホーム画面に追加」から開いてONにしてください。', 'error');
    return;
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    closeSettingsModal();
    showStatus('このブラウザはPush通知に対応していません。', 'error');
    return;
  }

  try {
    const reg = await getSwRegistration();
    let sub = await reg.pushManager.getSubscription();

    const nextPrefs = { ...pushPrefs, [kind]: !pushPrefs[kind] };

    if (nextPrefs[kind]) {
      if (Notification.permission !== 'granted') {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          showStatus('通知が拒否されました。ブラウザの設定から許可してください。', 'error');
          return;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }
    } else if (!sub) {
      pushPrefs = nextPrefs;
      renderPushToggleButtons();
      return;
    }

    const subJson = sub.toJSON();
    const { error } = await supabaseClient.from('push_subscriptions').upsert(
      {
        user_id: currentUserId,
        endpoint: sub.endpoint,
        subscription_json: subJson,
        notify_personal: nextPrefs.personal,
        notify_topic: nextPrefs.topic,
      },
      { onConflict: 'endpoint' }
    );

    if (error) throw error;

    pushPrefs = nextPrefs;
    renderPushToggleButtons();
    const label = kind === 'personal' ? '自分宛ての通知' : '話題提供の通知';
    showStatus(`${label}を${nextPrefs[kind] ? 'ON' : 'OFF'}にしました。`);
  } catch (err) {
    showStatus(`通知設定エラー: ${err.message}`, 'error');
  }
}

pushPersonalBtn.addEventListener('click', () => togglePushPref('personal'));
pushTopicBtn.addEventListener('click', () => togglePushPref('topic'));

// --------------------------------------------------
// ホーム・ハブ画面切り替え
// --------------------------------------------------
async function showHomeView() {
  clearStatus();
  await stopWaiting(true);
  cleanupRoomSubscriptions();
  activeRoom = null;

  messageHubView.classList.add('hidden');
  randomView.classList.add('hidden');
  topicView.classList.add('hidden');
  homeView.classList.remove('hidden');

  try {
    const { data } = await supabaseClient.rpc('get_active_random_room');
    if (data && data.room) {
      homeChatBadge.classList.remove('hidden');
    } else {
      homeChatBadge.classList.add('hidden');
    }
  } catch (_) {
    homeChatBadge.classList.add('hidden');
  }
}

document.getElementById('go-chat-btn').addEventListener('click', async () => {
  clearStatus();
  homeView.classList.add('hidden');
  messageHubView.classList.add('hidden');
  topicView.classList.add('hidden');
  randomView.classList.remove('hidden');
  await initRandomTab();
});

document.getElementById('go-message-btn').addEventListener('click', () => {
  clearStatus();
  homeView.classList.add('hidden');
  randomView.classList.add('hidden');
  topicView.classList.add('hidden');
  messageHubView.classList.remove('hidden');
  loadInbox();
  loadSentHistory();
});

document.getElementById('go-topic-btn').addEventListener('click', async () => {
  clearStatus();
  homeView.classList.add('hidden');
  randomView.classList.add('hidden');
  messageHubView.classList.add('hidden');
  topicView.classList.remove('hidden');
  topicCurrentPage = 1;
  await loadTopics(1);
});

document.getElementById('go-event-btn').addEventListener('click', () => {
  showStatus('イベント機能は近日公開予定です。');
});

document.querySelectorAll('.back-home-btn').forEach((btn) => {
  btn.addEventListener('click', showHomeView);
});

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

  const name = authNameInput.value.trim();
  const tag = normalizeTag(authTagInput.value);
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
      localStorage.setItem(SAVED_NAME_KEY, name);
      localStorage.setItem(SAVED_TAG_KEY, tag);
      showStatus(`「${name} ${tag}」で登録しました。`);
      setAuthMode('login');
    } else {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      localStorage.setItem(SAVED_NAME_KEY, name);
      localStorage.setItem(SAVED_TAG_KEY, tag);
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
  closeSettingsModal();
  await stopWaiting(true);
  cleanupRoomSubscriptions();
  try {
    if ('serviceWorker' in navigator) {
      const reg = await getSwRegistration();
      const sub = reg && (await reg.pushManager.getSubscription());
      if (sub) {
        await supabaseClient.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        await sub.unsubscribe();
      }
    }
  } catch (_) {}

  await supabaseClient.auth.signOut();
  currentUserId = null;
  currentProfile = { name: '', tag: '' };
  pushPrefs = { personal: false, topic: false };
  clearStatus();
  setAuthMode('login');
  await refreshSessionUI();
});

// メッセージ画面内タブ切り替え
document.querySelectorAll('.app-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.app-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.msg-tab-view').forEach((v) => v.classList.add('hidden'));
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
  showStatus(`${targetName} (${targetTag}) に送信しました。`);
});

// 受信箱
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
      onSaveImage: () => openMessageImageModal(item.content, item.created_at, { theme: 'blue' }),
      onDelete: async () => {
        await supabaseClient.from('inbox_messages').delete().eq('id', item.id);
        loadInbox();
      },
    });
    inboxList.appendChild(card);
  });
}

// 送信履歴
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

  if (onDelete) {
    const delBtn = document.createElement('button');
    delBtn.className = 'delete-btn';
    delBtn.type = 'button';
    delBtn.textContent = '削除';
    delBtn.addEventListener('click', onDelete);
    actions.appendChild(delBtn);
  }

  meta.appendChild(metaSpan);
  meta.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'card-body';
  body.textContent = bodyText;

  card.appendChild(meta);
  card.appendChild(body);

  if (onSaveImage) {
    const foot = document.createElement('div');
    foot.className = 'card-foot';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-img-btn';
    saveBtn.type = 'button';
    saveBtn.innerHTML =
      '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' +
      '<rect x="3" y="3" width="18" height="18" rx="2"/>' +
      '<circle cx="8.5" cy="8.5" r="1.5"/>' +
      '<polyline points="21 15 16 10 5 21"/>' +
      '</svg>' +
      '<span>画像で保存</span>';
    saveBtn.addEventListener('click', onSaveImage);

    foot.appendChild(saveBtn);
    card.appendChild(foot);
  }

  return card;
}

// --------------------------------------------------
// 話題提供（ピンク色の匿名ボード・10件ずつページネーション・画像保存）
// --------------------------------------------------
topicForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearStatus();

  const text = topicContentInput.value.trim();
  if (!text) return;

  const { error } = await supabaseClient.rpc('post_topic', { p_content: text });
  if (error) {
    showStatus(`投稿エラー: ${error.message}`, 'error');
    return;
  }

  topicForm.reset();
  showStatus('話題を匿名で投稿しました。');
  topicCurrentPage = 1;
  await loadTopics(1);
});

async function loadTopics(page = topicCurrentPage) {
  topicCurrentPage = Math.max(1, page);
  topicList.textContent = '読み込み中...';
  topicPaginationEl.classList.add('hidden');

  const from = (topicCurrentPage - 1) * TOPIC_PAGE_SIZE;
  const to = from + TOPIC_PAGE_SIZE - 1;

  const { data, count, error } = await supabaseClient
    .from('topics')
    .select('id, content, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    topicList.textContent = `読み込みに失敗しました (${error.code || ''}: ${error.message})`;
    topicTotalBadge.textContent = '';
    return;
  }

  const totalCount = count || 0;
  topicTotalBadge.textContent = totalCount > 0 ? `(${totalCount})` : '';

  if (totalCount === 0) {
    topicList.textContent = 'まだ話題はありません。最初の話題を投稿してみましょう ⋆';
    return;
  }

  const totalPages = Math.ceil(totalCount / TOPIC_PAGE_SIZE);
  if (topicCurrentPage > totalPages) {
    await loadTopics(totalPages);
    return;
  }

  topicList.textContent = '';
  data.forEach((item) => {
    const card = createMessageCard({
      metaText: `匿名のお題 ｜ ${formatDate(item.created_at)}`,
      bodyText: item.content,
      onSaveImage: () => openMessageImageModal(item.content, item.created_at, { theme: 'topic' }),
    });
    card.classList.add('topic-card');
    topicList.appendChild(card);
  });

  renderTopicPagination(topicCurrentPage, totalPages);
}

function buildPageItems(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  if (current > 3) pages.push('...');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (current < total - 2) pages.push('...');
  pages.push(total);
  return pages;
}

function renderTopicPagination(current, totalPages) {
  topicPaginationEl.textContent = '';
  if (totalPages <= 1) {
    // 1ページのみの時は「1」だけ見せるか隠すか：1/1が分かりやすいよう1のみ表示
    const singleBtn = document.createElement('button');
    singleBtn.className = 'page-btn active';
    singleBtn.type = 'button';
    singleBtn.textContent = '1';
    topicPaginationEl.appendChild(singleBtn);
    topicPaginationEl.classList.remove('hidden');
    return;
  }

  const prevBtn = document.createElement('button');
  prevBtn.className = 'page-btn';
  prevBtn.type = 'button';
  prevBtn.textContent = '←';
  prevBtn.disabled = current <= 1;
  prevBtn.addEventListener('click', () => loadTopics(current - 1));
  topicPaginationEl.appendChild(prevBtn);

  buildPageItems(current, totalPages).forEach((item) => {
    if (item === '...') {
      const span = document.createElement('span');
      span.className = 'page-ellipsis';
      span.textContent = '…';
      topicPaginationEl.appendChild(span);
    } else {
      const btn = document.createElement('button');
      btn.className = `page-btn${item === current ? ' active' : ''}`;
      btn.type = 'button';
      btn.textContent = String(item);
      btn.addEventListener('click', () => {
        if (item !== current) loadTopics(item);
      });
      topicPaginationEl.appendChild(btn);
    }
  });

  const nextBtn = document.createElement('button');
  nextBtn.className = 'page-btn';
  nextBtn.type = 'button';
  nextBtn.textContent = '→';
  nextBtn.disabled = current >= totalPages;
  nextBtn.addEventListener('click', () => loadTopics(current + 1));
  topicPaginationEl.appendChild(nextBtn);

  topicPaginationEl.classList.remove('hidden');
}

document.getElementById('refresh-topics-btn').addEventListener('click', () => loadTopics(topicCurrentPage));

// --------------------------------------------------
// ランダムチャット機能
// --------------------------------------------------
async function initRandomTab() {
  const { data, error } = await supabaseClient.rpc('get_active_random_room');
  if (error) {
    showStatus(`ランダムチャット取得エラー: ${error.message}`, 'error');
    showLobby();
    return;
  }
  syncServerOffset(data.server_now);

  if (data.room) {
    await stopWaiting(false);
    await enterRoom(data.room);
  } else {
    showLobby();
    await loadRandomHistory();
  }
}

function showLobby() {
  cleanupRoomSubscriptions();
  activeRoom = null;
  randomRoomPanel.classList.add('hidden');
  randomLobby.classList.remove('hidden');
}

async function stopWaiting(leaveDb = true) {
  const wasWaiting = isWaitingForMatch;
  isWaitingForMatch = false;

  if (queuePollTimer) {
    clearInterval(queuePollTimer);
    queuePollTimer = null;
  }
  if (lobbyMatchChannel) {
    await supabaseClient.removeChannel(lobbyMatchChannel);
    lobbyMatchChannel = null;
  }
  lobbyWaitingControls.classList.add('hidden');
  lobbyIdleControls.classList.remove('hidden');

  if (leaveDb && wasWaiting && currentUserId) {
    try {
      await supabaseClient.rpc('leave_random_queue');
    } catch (_) {}
  }
}

function cleanupRoomSubscriptions() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (roomChannel) {
    supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
}

document.getElementById('start-random-btn').addEventListener('click', async () => {
  clearStatus();
  isWaitingForMatch = true;
  lobbyIdleControls.classList.add('hidden');
  lobbyWaitingControls.classList.remove('hidden');

  if (!lobbyMatchChannel) {
    lobbyMatchChannel = supabaseClient
      .channel('random-lobby-match')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'random_rooms' },
        async (payload) => {
          const r = payload.new;
          if (r && r.status === 'active') {
            await stopWaiting(false);
            await enterRoom(r);
          }
        }
      )
      .subscribe();
  }

  await pollJoinRandomChat();
  if (isWaitingForMatch && !activeRoom && !queuePollTimer) {
    queuePollTimer = setInterval(pollJoinRandomChat, 4000);
  }
});

async function pollJoinRandomChat() {
  const { data, error } = await supabaseClient.rpc('join_random_chat');
  if (error) {
    showStatus(`マッチングエラー: ${error.message}`, 'error');
    await stopWaiting(true);
    return;
  }
  syncServerOffset(data.server_now);

  if (data.state === 'matched' && data.room) {
    await stopWaiting(false);
    await enterRoom(data.room);
  }
}

document.getElementById('cancel-random-btn').addEventListener('click', async () => {
  await stopWaiting(true);
});

window.addEventListener('beforeunload', () => {
  if (isWaitingForMatch && currentUserId) {
    supabaseClient.rpc('leave_random_queue');
  }
});

async function enterRoom(room) {
  cleanupRoomSubscriptions();
  activeRoom = room;
  renderedChatIds = new Set();

  randomLobby.classList.add('hidden');
  randomRoomPanel.classList.remove('hidden');

  updateRoomUIState(room);
  await loadRoomMessages(room.id);

  roomChannel = supabaseClient
    .channel(`random-room-${room.id}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'random_messages',
        filter: `room_id=eq.${room.id}`,
      },
      (payload) => {
        if (payload.new) {
          appendChatBubble(payload.new);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'random_rooms',
        filter: `id=eq.${room.id}`,
      },
      (payload) => {
        if (payload.new) {
          activeRoom = payload.new;
          updateRoomUIState(activeRoom);
        }
      }
    )
    .subscribe();
}

function updateRoomUIState(room) {
  const expiresMs = new Date(room.expires_at).getTime();
  const isEnded = room.status === 'ended' || getServerNowMs() >= expiresMs;

  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }

  if (isEnded) {
    chatTimerEl.textContent = '終了';
    endChatBtn.classList.add('hidden');
    backToLobbyBtn.classList.remove('hidden');
    chatSendForm.classList.add('hidden');
    chatEndedBanner.classList.remove('hidden');
  } else {
    endChatBtn.classList.remove('hidden');
    backToLobbyBtn.classList.add('hidden');
    chatSendForm.classList.remove('hidden');
    chatEndedBanner.classList.add('hidden');

    const tick = async () => {
      const diffSec = Math.max(0, Math.floor((expiresMs - getServerNowMs()) / 1000));
      const mm = String(Math.floor(diffSec / 60)).padStart(2, '0');
      const ss = String(diffSec % 60).padStart(2, '0');
      chatTimerEl.textContent = `${mm}:${ss}`;

      if (diffSec <= 0) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        await supabaseClient.rpc('end_random_room', { p_room_id: room.id });
        activeRoom.status = 'ended';
        updateRoomUIState(activeRoom);
      }
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }
}

async function loadRoomMessages(roomId) {
  chatMessagesEl.textContent = '';

  const sys = document.createElement('div');
  sys.className = 'chat-sys';
  sys.textContent = '⋆ 完全匿名チャット（1時間で終了／名前やタグは言わないこと）⋆';
  chatMessagesEl.appendChild(sys);

  const { data, error } = await supabaseClient
    .from('random_messages')
    .select('id, sender_id, content, created_at')
    .eq('room_id', roomId)
    .order('created_at', { ascending: true });

  if (error) {
    const errDiv = document.createElement('div');
    errDiv.className = 'chat-sys';
    errDiv.textContent = `読み込みエラー: ${error.message}`;
    chatMessagesEl.appendChild(errDiv);
    return;
  }

  data.forEach((msg) => appendChatBubble(msg));
}

function appendChatBubble(msg) {
  if (renderedChatIds.has(msg.id)) return;
  renderedChatIds.add(msg.id);

  const isMe = msg.sender_id === currentUserId;
  const row = document.createElement('div');
  row.className = `bubble-row ${isMe ? 'me' : 'partner'}`;

  const label = document.createElement('div');
  label.className = 'bubble-label';
  label.textContent = isMe ? 'あなた' : 'あいて';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = msg.content;

  row.appendChild(label);
  row.appendChild(bubble);
  chatMessagesEl.appendChild(row);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

chatSendForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeRoom) return;
  const text = chatInput.value.trim();
  if (!text) return;

  chatInput.value = '';
  const { error } = await supabaseClient.rpc('send_random_chat_message', {
    p_room_id: activeRoom.id,
    p_content: text,
  });

  if (error) {
    showStatus(error.message, 'error');
    chatInput.value = text;
  }
});

endChatBtn.addEventListener('click', async () => {
  if (!activeRoom) return;
  if (!confirm('チャットを終了しますか？（終了後も会話履歴は閲覧できます）')) {
    return;
  }
  const { error } = await supabaseClient.rpc('end_random_room', { p_room_id: activeRoom.id });
  if (error) {
    showStatus(error.message, 'error');
    return;
  }
  activeRoom.status = 'ended';
  updateRoomUIState(activeRoom);
});

backToLobbyBtn.addEventListener('click', async () => {
  showLobby();
  await loadRandomHistory();
});

async function loadRandomHistory() {
  randomHistoryList.textContent = '読み込み中...';
  await supabaseClient.rpc('expire_my_random_rooms');

  const { data, error } = await supabaseClient
    .from('random_rooms')
    .select('id, status, started_at, expires_at, ended_at')
    .order('started_at', { ascending: false });

  if (error) {
    randomHistoryList.textContent = `読み込みに失敗しました (${error.message})`;
    return;
  }
  if (data.length === 0) {
    randomHistoryList.textContent = '過去のランダムチャットはまだありません。';
    return;
  }

  randomHistoryList.textContent = '';
  data.forEach((room) => {
    const card = document.createElement('div');
    card.className = 'card';

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const metaSpan = document.createElement('span');
    const stateText = room.status === 'active' ? '進行中' : '終了';
    metaSpan.textContent = `${formatDate(room.started_at)} ｜ ${stateText}`;

    const openBtn = document.createElement('button');
    openBtn.className = 'save-btn';
    openBtn.type = 'button';
    openBtn.textContent = 'ログを開く';
    openBtn.addEventListener('click', () => enterRoom(room));

    meta.appendChild(metaSpan);
    meta.appendChild(openBtn);
    card.appendChild(meta);
    randomHistoryList.appendChild(card);
  });
}

document.getElementById('refresh-rooms-btn').addEventListener('click', loadRandomHistory);

// --------------------------------------------------
// 届いたメッセージ／話題提供をマシュマロ比率の切手PNGとして生成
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

async function openMessageImageModal(content, createdAt, options = {}) {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const isTopic = options.theme === 'topic';
  const palette = isTopic
    ? {
        bg: '#fdf6f8',
        grid: '#f0dde4',
        main: '#c996a6',
        dark: '#a66f81',
        soft: '#f6e7ec',
        pale: '#fdf6f8',
        line: '#e5cad3',
        dot: '#f3dde4',
        headerTitle: '★ anon-post topic',
        pillText: 'topic: 匿名のお題',
        filePrefix: 'topic',
      }
    : {
        bg: '#eef3f8',
        grid: '#dde6f0',
        main: '#8fa3b9',
        dark: '#6f849c',
        soft: '#e3ecf5',
        pale: '#f5f8fc',
        line: '#cad7e4',
        dot: '#e4ecf4',
        headerTitle: '★ anon-post.com',
        pillText: currentProfile.name
          ? `to: ${currentProfile.name} ${currentProfile.tag}`
          : 'to: anonymous',
        filePrefix: 'message',
      };

  const W = 800;
  const outerPad = 36;
  const stampPad = 18;
  const cardX = outerPad + stampPad;
  const cardY = outerPad + stampPad;
  const cardW = W - (outerPad + stampPad) * 2;
  const headerH = 60;
  const bodyPadX = 46;
  const bodyPadY = 44;
  const lineH = 48;
  const footerH = 72;

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  tempCtx.font = '500 28px "Zen Maru Gothic", sans-serif';
  const lines = wrapTextLines(tempCtx, content, cardW - bodyPadX * 2);

  const textTotalH = lines.length * lineH;
  const bodyH = Math.max(270, textTotalH + bodyPadY * 2);
  const cardH = headerH + bodyH + footerH;
  const H = cardH + (outerPad + stampPad) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. 方眼背景
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = palette.grid;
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

  // 2. 切手台紙（点線枠）
  const sx = outerPad;
  const sy = outerPad;
  const sw = W - outerPad * 2;
  const sh = H - outerPad * 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx, sy, sw, sh);

  ctx.strokeStyle = palette.main;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 7]);
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.setLineDash([]);

  // 3. カード本体
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 4. ヘッダー帯
  ctx.fillStyle = palette.main;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  ctx.fillStyle = '#ffffff';
  ctx.font = '23px "DotGothic16", monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(palette.headerTitle, cardX + 22, cardY + headerH / 2);

  ctx.textAlign = 'right';
  ctx.font = '19px "DotGothic16", monospace';
  ctx.fillText('_  □  ×', cardX + cardW - 22, cardY + headerH / 2);
  ctx.textAlign = 'left';

  // 5. ドット背景
  ctx.fillStyle = palette.dot;
  for (let dx = cardX + 22; dx < cardX + cardW - 14; dx += 22) {
    for (let dy = cardY + headerH + 22; dy < cardY + headerH + bodyH - 14; dy += 22) {
      ctx.fillRect(dx, dy, 2, 2);
    }
  }

  // 6. 本文（1行に収まる短い文は中央寄せ、2行以上は左寄せ）
  ctx.fillStyle = '#3c4654';
  ctx.font = '500 28px "Zen Maru Gothic", sans-serif';
  ctx.textBaseline = 'top';
  const textStartY = cardY + headerH + (bodyH - textTotalH) / 2;

  if (lines.length === 1) {
    ctx.textAlign = 'center';
    ctx.fillText(lines[0], cardX + cardW / 2, textStartY);
  } else {
    ctx.textAlign = 'left';
    lines.forEach((line, i) => {
      ctx.fillText(line, cardX + bodyPadX, textStartY + i * lineH);
    });
  }
  ctx.textAlign = 'left';

  // 7. フッター帯
  const footerY = cardY + headerH + bodyH;
  ctx.fillStyle = palette.pale;
  ctx.fillRect(cardX, footerY, cardW, footerH);

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(cardX, footerY);
  ctx.lineTo(cardX + cardW, footerY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '21px "DotGothic16", monospace';
  const pillW = Math.min(cardW - 140, ctx.measureText(palette.pillText).width + 34);
  const pillH = 38;
  const pillX = cardX + 22;
  const pillY = footerY + (footerH - pillH) / 2;

  ctx.fillStyle = palette.soft;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 999);
  ctx.fill();

  ctx.fillStyle = palette.dark;
  ctx.textBaseline = 'middle';
  ctx.fillText(palette.pillText, pillX + 17, footerY + footerH / 2);

  ctx.textAlign = 'right';
  ctx.fillStyle = palette.main;
  ctx.font = '19px "DotGothic16", monospace';
  ctx.fillText('⋆  ⋆  ⋆', cardX + cardW - 22, footerY + footerH / 2);
  ctx.textAlign = 'left';

  // 8. 内側カード枠線
  ctx.strokeStyle = palette.main;
  ctx.lineWidth = 3;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  const dataUrl = canvas.toDataURL('image/png');
  previewImg.src = dataUrl;
  downloadImgBtn.href = dataUrl;
  const dateSlug = new Date(createdAt).toISOString().slice(0, 10);
  downloadImgBtn.download = `${palette.filePrefix}_${dateSlug}.png`;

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
    currentUserId = session.user.id;
    authSection.classList.add('hidden');
    appSection.classList.remove('hidden');
    userBar.classList.remove('hidden');
    winDots.classList.add('hidden');
    openSettingsBtn.classList.remove('hidden');

    const { data: profile, error: profErr } = await supabaseClient
      .from('profiles')
      .select('name, tag')
      .eq('id', session.user.id)
      .single();

    if (profile) {
      currentProfile = profile;
      const fullId = `${profile.name} ${profile.tag}`;
      myIdentityEl.textContent = fullId;
      settingsIdentityEl.textContent = fullId;
      localStorage.setItem(SAVED_NAME_KEY, profile.name);
      localStorage.setItem(SAVED_TAG_KEY, profile.tag);
    } else if (profErr) {
      myIdentityEl.textContent = `(取得エラー: ${profErr.message})`;
      settingsIdentityEl.textContent = '取得エラー';
    }

    await updatePushButtonUI();
    await showHomeView();
  } else {
    currentUserId = null;
    authSection.classList.remove('hidden');
    appSection.classList.add('hidden');
    userBar.classList.add('hidden');
    winDots.classList.remove('hidden');
    openSettingsBtn.classList.add('hidden');
    closeSettingsModal();
    myIdentityEl.textContent = '';
    settingsIdentityEl.textContent = '';
    restoreSavedAuthFields();
  }
}

supabaseClient.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    refreshSessionUI();
  }
});

refreshSessionUI();
