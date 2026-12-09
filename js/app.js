/* ============================================================
   杏仁小站 · 主逻辑（腾讯云开发 CloudBase 版）
   ============================================================ */
(function () {
  'use strict';

  const CFG = window.SITE_CONFIG || {};
  const COLLECTION = 'messages';

  // ---------- 工具函数 ----------
  const $ = (sel) => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, ms || 2200);
  }

  function formatTime(ts) {
    if (!ts) return '';
    const date = new Date(ts);
    const now = new Date();
    const diff = now - date;
    const min = 60 * 1000, hour = 60 * min, day = 24 * hour;
    if (diff < min) return '刚刚';
    if (diff < hour) return Math.floor(diff / min) + ' 分钟前';
    if (diff < day) return Math.floor(diff / hour) + ' 小时前';
    if (diff < 2 * day) return '昨天';
    if (diff < 7 * day) return Math.floor(diff / day) + ' 天前';
    const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
    const pad = (n) => String(n).padStart(2, '0');
    if (y === now.getFullYear()) return m + ' 月 ' + d + ' 日';
    return y + '-' + pad(m) + '-' + pad(d);
  }

  // 根据名字生成一个柔和的渐变（用于默认头像）
  const PASTELS = [
    'linear-gradient(135deg,#a9c9ee,#c8b8e8)',
    'linear-gradient(135deg,#f6c3d3,#e792a6)',
    'linear-gradient(135deg,#a8d8c9,#7fb8d9)',
    'linear-gradient(135deg,#f6d9a8,#f0b8c6)',
    'linear-gradient(135deg,#b9c9f0,#e0b8d8)',
    'linear-gradient(135deg,#a9d6e8,#b8d0f0)',
  ];
  function pastelFor(name) {
    let h = 0;
    const s = String(name || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PASTELS[h % PASTELS.length];
  }

  // ---------- CloudBase 初始化 ----------
  let app = null, db = null, configured = false;

  function initCloudbase() {
    const cloudbase = window.cloudbase;
    const env = CFG.cloudbaseEnv || '';
    if (!cloudbase || !env || env.indexOf('在这里填写') >= 0) return false;
    app = cloudbase.init({
      env: env,
      region: CFG.cloudbaseRegion || 'ap-shanghai',
    });
    db = app.database();
    configured = true;
    return true;
  }

  // auth 在 v2 是方法 app.auth()，在 v3 是对象 app.auth，做兼容
  function getAuth() {
    const a = app.auth;
    return (typeof a === 'function') ? a.call(app, { persistence: 'local' }) : a;
  }

  // 匿名登录（无需注册）
  async function ensureAuth() {
    const auth = getAuth();
    // 先看是否已登录（匿名状态会被本地持久化）
    try {
      const st = await auth.getLoginState();
      if (st) return true;
    } catch (e) { /* 忽略，继续走匿名登录 */ }
    // 未登录则匿名登录
    let res;
    try { res = await auth.signInAnonymously({}); }
    catch (e) { /* 忽略，下面统一判断 */ }
    if (res && res.error) {
      throw new Error((res.error && res.error.message) || '匿名登录失败');
    }
    return true;
  }

  // ---------- 图片处理 ----------
  function loadImageEl(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  // 压缩图片到合理尺寸（自动处理 EXIF 方向）
  async function compressImage(file, maxDim = 1280, quality = 0.85) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (e) {
      bitmap = await loadImageEl(file);
    }
    let w = bitmap.width, h = bitmap.height;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    return await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  }

  // 上传图片到云存储，返回 fileID（cloud://...）
  async function uploadImage(blob) {
    const name = 'messages/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg';
    const res = await app.uploadFile({ cloudPath: name, filePath: blob });
    return res.fileID;
  }

  // 把一批 fileID 换成临时访问链接
  async function resolveFileUrls(fileIds) {
    const unique = [...new Set(fileIds.filter(Boolean))];
    if (!unique.length) return new Map();
    try {
      const res = await app.getTempFileURL({ fileList: unique });
      const map = new Map();
      (res.fileList || []).forEach((item) => {
        if (item && item.fileID && (item.tempFileURL || item.download_url)) {
          map.set(item.fileID, item.tempFileURL || item.download_url);
        }
      });
      return map;
    } catch (e) {
      console.error('getTempFileURL failed', e);
      return new Map();
    }
  }

  // ---------- 数据读写 ----------
  async function saveMessage(fields) {
    const res = await db.collection(COLLECTION).add({
      author: fields.author || '',
      avatarFileId: fields.avatarFileId || '',
      content: fields.content || '',
      imageFileId: fields.imageFileId || '',
      section: fields.section,
      visibility: fields.visibility || 'public',
      createdAt: Date.now(),
    });
    return res;
  }

  function noteQuery() {
    return db.collection(COLLECTION).where({ section: 'note' }).orderBy('createdAt', 'desc');
  }
  function guestQuery(includePrivate) {
    let q = db.collection(COLLECTION);
    q = includePrivate
      ? q.where({ section: 'guest' })
      : q.where({ section: 'guest', visibility: 'public' });
    return q.orderBy('createdAt', 'desc');
  }

  async function removeMessage(doc) {
    await db.collection(COLLECTION).doc(doc._id).remove();
  }

  // ---------- 全局状态 ----------
  const state = {
    activeTab: 'note',
    isAdmin: false,
    guestAvatarBlob: null,
    guestImageBlob: null,
    guestVisibility: 'public',
    noteAvatarBlob: null,
    noteImageBlob: null,
    noteOffset: 0, noteHasMore: true, noteLoading: false,
    guestOffset: 0, guestHasMore: true, guestLoading: false,
  };

  // ---------- 头像 / 名称本地记忆 ----------
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  function setAvatarPreview(boxEl, urlOrChar, isChar) {
    boxEl.innerHTML = '';
    boxEl.style.background = '';
    boxEl.style.color = '';
    if (!isChar && urlOrChar) {
      const img = document.createElement('img');
      img.src = urlOrChar; img.alt = '';
      boxEl.appendChild(img);
    } else {
      boxEl.style.background = pastelFor(urlOrChar);
      boxEl.style.color = '#fff';
      boxEl.textContent = urlOrChar ? String(urlOrChar).trim().charAt(0) : '友';
    }
  }

  async function setHeroAvatar() {
    const box = $('#heroAvatar');
    const id = ls.get('xingren_admin_avatar');
    if (id) {
      const m = await resolveFileUrls([id]);
      const url = m.get(id);
      if (url) {
        box.innerHTML = '';
        box.style.background = 'transparent';
        const img = document.createElement('img');
        img.src = url; img.alt = '';
        box.appendChild(img);
      }
    }
  }

  // ---------- 卡片渲染 ----------
  function makeCard(doc, urlMap) {
    const author = (doc.author || '').trim() || CFG.defaultName || '匿名友友';
    const avatarUrl = urlMap.get(doc.avatarFileId) || '';
    const content = doc.content || '';
    const imageUrl = urlMap.get(doc.imageFileId) || '';
    const isNote = doc.section === 'note';
    const isPrivate = doc.visibility === 'private';

    const card = document.createElement('div');
    card.className = 'card';

    // 头部
    const head = document.createElement('div');
    head.className = 'card-head';
    const av = document.createElement('div');
    av.className = 'card-avatar';
    if (avatarUrl) {
      const img = document.createElement('img'); img.src = avatarUrl; img.alt = '';
      av.appendChild(img);
    } else {
      av.style.background = pastelFor(author);
      av.style.color = '#fff';
      av.textContent = author.trim().charAt(0) || '友';
    }
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const name = document.createElement('div');
    name.className = 'card-name';
    name.innerHTML = isNote ? '<span class="is-owner">' + esc(author) + '</span>' : esc(author);
    const time = document.createElement('div');
    time.className = 'card-time';
    time.textContent = formatTime(doc.createdAt);
    meta.appendChild(name); meta.appendChild(time);
    head.appendChild(av); head.appendChild(meta);

    if (isPrivate) {
      const b = document.createElement('span');
      b.className = 'card-badge is-private';
      b.textContent = '🤫 仅你可见';
      head.appendChild(b);
    } else if (isNote) {
      const b = document.createElement('span');
      b.className = 'card-badge is-note';
      b.textContent = '🌙 碎碎念';
      head.appendChild(b);
    }
    card.appendChild(head);

    // 正文
    if (content) {
      const c = document.createElement('div');
      c.className = 'card-content';
      c.textContent = content;
      card.appendChild(c);
    }

    // 图片
    if (imageUrl) {
      const wrap = document.createElement('div');
      wrap.className = 'card-image';
      const img = document.createElement('img');
      img.src = imageUrl; img.alt = '图片';
      img.loading = 'lazy';
      img.addEventListener('click', () => openLightbox(imageUrl));
      wrap.appendChild(img);
      card.appendChild(wrap);
    }

    // 底部（管理员可删除）
    if (state.isAdmin) {
      const foot = document.createElement('div');
      foot.className = 'card-foot';
      const del = document.createElement('button');
      del.className = 'card-del';
      del.textContent = '删除';
      del.addEventListener('click', () => deleteMessage(doc));
      foot.appendChild(del);
      card.appendChild(foot);
    }

    return card;
  }

  // ---------- 灯箱 ----------
  function openLightbox(url) {
    $('#lightboxImg').src = url;
    $('#lightbox').hidden = false;
  }

  // ---------- 加载信息流 ----------
  async function fetchAndRender(query, feedEl, offset, pageSize) {
    const res = await query.limit(pageSize).skip(offset).get();
    const docs = res.data || [];
    // 收集所有图片 fileID，批量换临时链接
    const fileIds = [];
    docs.forEach((d) => { if (d.avatarFileId) fileIds.push(d.avatarFileId); if (d.imageFileId) fileIds.push(d.imageFileId); });
    const urlMap = await resolveFileUrls(fileIds);
    docs.forEach((d) => feedEl.appendChild(makeCard(d, urlMap)));
    return docs.length;
  }

  async function loadNotes(reset) {
    if (!configured) return;
    if (reset) { state.noteOffset = 0; state.noteHasMore = true; $('#noteFeed').innerHTML = ''; }
    if (state.noteLoading || !state.noteHasMore) return;
    state.noteLoading = true;
    const feed = $('#noteFeed');
    feed.appendChild(skeleton());
    try {
      const count = await fetchAndRender(noteQuery(), feed, state.noteOffset, CFG.pageSize || 15);
      state.noteOffset += count;
      state.noteHasMore = count >= (CFG.pageSize || 15);
      $('#noteEmpty').hidden = !(state.noteOffset === 0);
      $('#noteLoadMore').hidden = !state.noteHasMore;
    } catch (e) {
      toast('加载失败，请检查网络或配置');
      console.error(e);
    } finally {
      const sk = feed.querySelector('.skeleton'); if (sk) sk.remove();
      state.noteLoading = false;
    }
  }

  async function loadGuests(reset) {
    if (!configured) return;
    if (reset) { state.guestOffset = 0; state.guestHasMore = true; $('#guestFeed').innerHTML = ''; }
    if (state.guestLoading || !state.guestHasMore) return;
    state.guestLoading = true;
    const feed = $('#guestFeed');
    feed.appendChild(skeleton());
    try {
      const count = await fetchAndRender(guestQuery(state.isAdmin), feed, state.guestOffset, CFG.pageSize || 15);
      state.guestOffset += count;
      state.guestHasMore = count >= (CFG.pageSize || 15);
      $('#guestEmpty').hidden = !(state.guestOffset === 0);
      $('#guestLoadMore').hidden = !state.guestHasMore;
    } catch (e) {
      toast('加载失败，请检查网络或配置');
      console.error(e);
    } finally {
      const sk = feed.querySelector('.skeleton'); if (sk) sk.remove();
      state.guestLoading = false;
    }
  }

  function skeleton() {
    const el = document.createElement('div');
    el.className = 'skeleton';
    el.innerHTML =
      '<div class="sk-line sk-w40"></div>' +
      '<div class="sk-line"></div>' +
      '<div class="sk-line sk-w60"></div>';
    return el;
  }

  // ---------- 提交留言（友友）----------
  async function submitGuest() {
    if (!configured) { toast('请先在 js/config.js 里填写环境 ID'); return; }
    const content = $('#guestContent').value.trim();
    const name = $('#guestName').value.trim();
    const hasImage = !!state.guestImageBlob;
    if (!content && !hasImage) { toast('写点话或加张图片吧 ✍️'); return; }

    const btn = $('#btnSubmitGuest');
    btn.disabled = true; btn.textContent = '提交中…';
    try {
      let avatarFileId = ls.get('xingren_guest_avatar') || '';
      if (state.guestAvatarBlob) avatarFileId = await uploadImage(state.guestAvatarBlob);
      let imageFileId = '';
      if (hasImage) imageFileId = await uploadImage(state.guestImageBlob);

      await saveMessage({
        author: name || CFG.defaultName,
        avatarFileId: avatarFileId,
        content: content,
        imageFileId: imageFileId,
        section: 'guest',
        visibility: state.guestVisibility,
      });

      // 记住名字和头像，方便下次
      if (name) ls.set('xingren_guest_name', name);
      if (avatarFileId) ls.set('xingren_guest_avatar', avatarFileId);

      toast(state.guestVisibility === 'private' ? '已悄悄发给杏仁 🤫' : '留言成功啦 🎉');
      resetGuestComposer();
      await loadGuests(true);
    } catch (e) {
      toast('提交失败，请重试');
      console.error(e);
    } finally {
      btn.disabled = false; btn.textContent = '提交留言';
    }
  }

  function resetGuestComposer() {
    $('#guestContent').value = '';
    $('#guestCharCount').textContent = '0';
    $('#guestCharCount').classList.remove('warn');
    state.guestImageBlob = null;
    $('#guestImagePreviewWrap').hidden = true;
    $('#guestImagePreview').src = '';
    state.guestAvatarBlob = null;
    const remembered = ls.get('xingren_guest_avatar');
    const rememberedName = ls.get('xingren_guest_name') || '';
    if (rememberedName) $('#guestName').value = rememberedName;
    if (remembered) {
      // 头像存的是 fileID，换临时链接显示
      resolveFileUrls([remembered]).then((m) => setAvatarPreview($('#guestAvatarPreview'), m.get(remembered), false));
    } else {
      setAvatarPreview($('#guestAvatarPreview'), rememberedName || '友', true);
    }
  }

  // ---------- 提交碎碎念（杏仁）----------
  async function submitNote() {
    if (!configured) { toast('请先在 js/config.js 里填写环境 ID'); return; }
    const content = $('#noteContent').value.trim();
    const hasImage = !!state.noteImageBlob;
    if (!content && !hasImage) { toast('写点碎碎念或加张图吧 🌙'); return; }

    const btn = $('#btnSubmitNote');
    btn.disabled = true; btn.textContent = '发布中…';
    try {
      let avatarFileId = ls.get('xingren_admin_avatar') || '';
      if (state.noteAvatarBlob) avatarFileId = await uploadImage(state.noteAvatarBlob);
      let imageFileId = '';
      if (hasImage) imageFileId = await uploadImage(state.noteImageBlob);

      await saveMessage({
        author: CFG.ownerName || '杏仁',
        avatarFileId: avatarFileId,
        content: content,
        imageFileId: imageFileId,
        section: 'note',
        visibility: 'public',
      });
      if (avatarFileId) ls.set('xingren_admin_avatar', avatarFileId);
      setHeroAvatar();

      toast('碎碎念发布啦 🌙');
      $('#noteContent').value = '';
      $('#noteCharCount').textContent = '0';
      state.noteImageBlob = null;
      $('#noteImagePreviewWrap').hidden = true;
      $('#noteImagePreview').src = '';
      await loadNotes(true);
    } catch (e) {
      toast('发布失败，请重试');
      console.error(e);
    } finally {
      btn.disabled = false; btn.textContent = '发布';
    }
  }

  // ---------- 删除 ----------
  async function deleteMessage(doc) {
    if (!confirm('确定要删除这条内容吗？')) return;
    try {
      await removeMessage(doc);
      toast('已删除');
      if (state.activeTab === 'note') await loadNotes(true);
      else await loadGuests(true);
    } catch (e) {
      toast('删除失败');
      console.error(e);
    }
  }

  // ---------- 管理员 ----------
  async function verifyPassword(input) {
    if (!window.crypto || !crypto.subtle) {
      toast('当前环境不支持安全校验，请在 https 下访问');
      return false;
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    const hex = [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
    return hex === CFG.adminPasswordHash;
  }

  function setAdmin(on) {
    state.isAdmin = on;
    try { sessionStorage.setItem('xingren_admin', on ? '1' : ''); } catch (e) {}
    $('#adminBarNote').hidden = !on;
    if (!on) $('#noteComposer').hidden = true;
    $('#btnLogout').hidden = !on;
    $('#btnOpenAdmin').hidden = on;
    if (state.activeTab === 'note') loadNotes(true);
    else loadGuests(true);
    if (on) toast('已进入管理模式 🔓');
  }

  // ---------- 标签页 ----------
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab').forEach((t) =>
      t.classList.toggle('is-active', t.dataset.tab === tab));
    $('#panel-note').hidden = tab !== 'note';
    $('#panel-guest').hidden = tab !== 'guest';
    if (tab === 'note') loadNotes(false);
    else loadGuests(false);
  }

  // ---------- 绑定事件 ----------
  function bindEvents() {
    document.querySelectorAll('.tab').forEach((t) =>
      t.addEventListener('click', () => switchTab(t.dataset.tab)));

    document.querySelectorAll('.seg-item').forEach((b) =>
      b.addEventListener('click', () => {
        document.querySelectorAll('.seg-item').forEach((x) => x.classList.remove('is-active'));
        b.classList.add('is-active');
        state.guestVisibility = b.dataset.vis;
      }));

    $('#guestContent').addEventListener('input', (e) => {
      const n = e.target.value.length;
      const c = $('#guestCharCount');
      c.textContent = n;
      c.classList.toggle('warn', n >= (CFG.maxContentLength || 1000));
    });
    $('#noteContent').addEventListener('input', (e) => {
      const n = e.target.value.length;
      const c = $('#noteCharCount');
      c.textContent = n;
      c.classList.toggle('warn', n >= (CFG.maxContentLength || 1000));
    });

    // 友友：头像
    $('#btnGuestAvatar').addEventListener('click', () => $('#guestAvatarInput').click());
    $('#guestAvatarInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const blob = await compressImage(f, 400, 0.85);
        state.guestAvatarBlob = blob;
        setAvatarPreview($('#guestAvatarPreview'), URL.createObjectURL(blob), false);
      } catch (err) { toast('头像处理失败'); console.error(err); }
    });

    // 友友：图片
    $('#btnGuestImage').addEventListener('click', () => $('#guestImageInput').click());
    $('#guestImageInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const blob = await compressImage(f, 1280, 0.85);
        state.guestImageBlob = blob;
        $('#guestImagePreview').src = URL.createObjectURL(blob);
        $('#guestImagePreviewWrap').hidden = false;
      } catch (err) { toast('图片处理失败'); console.error(err); }
    });
    $('#btnRemoveGuestImage').addEventListener('click', () => {
      state.guestImageBlob = null;
      $('#guestImagePreviewWrap').hidden = true;
      $('#guestImagePreview').src = '';
    });

    // 杏仁：头像
    $('#btnNoteAvatar').addEventListener('click', () => $('#noteAvatarInput').click());
    $('#noteAvatarInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const blob = await compressImage(f, 400, 0.85);
        state.noteAvatarBlob = blob;
        setAvatarPreview($('#noteAvatarPreview'), URL.createObjectURL(blob), false);
      } catch (err) { toast('头像处理失败'); console.error(err); }
    });

    // 杏仁：图片
    $('#btnNoteImage').addEventListener('click', () => $('#noteImageInput').click());
    $('#noteImageInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const blob = await compressImage(f, 1280, 0.85);
        state.noteImageBlob = blob;
        $('#noteImagePreview').src = URL.createObjectURL(blob);
        $('#noteImagePreviewWrap').hidden = false;
      } catch (err) { toast('图片处理失败'); console.error(err); }
    });
    $('#btnRemoveNoteImage').addEventListener('click', () => {
      state.noteImageBlob = null;
      $('#noteImagePreviewWrap').hidden = true;
      $('#noteImagePreview').src = '';
    });

    // 提交
    $('#btnSubmitGuest').addEventListener('click', submitGuest);
    $('#btnSubmitNote').addEventListener('click', submitNote);

    // 加载更多
    $('#guestLoadMore').addEventListener('click', () => loadGuests(false));
    $('#noteLoadMore').addEventListener('click', () => loadNotes(false));

    // 灯箱
    $('#lightbox').addEventListener('click', () => { $('#lightbox').hidden = true; });

    // 管理员
    $('#btnOpenAdmin').addEventListener('click', () => { $('#adminModal').hidden = false; });
    $('#btnAdminCancel').addEventListener('click', () => { $('#adminModal').hidden = true; $('#adminPassword').value = ''; $('#adminError').textContent = ''; });
    $('#btnAdminConfirm').addEventListener('click', async () => {
      const pwd = $('#adminPassword').value;
      const ok = await verifyPassword(pwd);
      if (ok) {
        $('#adminModal').hidden = true;
        $('#adminPassword').value = '';
        $('#adminError').textContent = '';
        setAdmin(true);
      } else {
        $('#adminError').textContent = '密码不对哦，再试试～';
      }
    });
    $('#adminPassword').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnAdminConfirm').click(); });
    $('#btnLogout').addEventListener('click', () => {
      $('#noteComposer').hidden = true;
      setAdmin(false);
    });
    $('#btnToggleNoteComposer').addEventListener('click', () => {
      const c = $('#noteComposer');
      c.hidden = !c.hidden;
      if (!c.hidden) {
        const remembered = ls.get('xingren_admin_avatar');
        if (remembered) {
          resolveFileUrls([remembered]).then((m) => setAvatarPreview($('#noteAvatarPreview'), m.get(remembered), false));
        } else {
          setAvatarPreview($('#noteAvatarPreview'), CFG.ownerName || '杏仁', true);
        }
      }
    });
  }

  // ---------- 启动 ----------
  async function boot() {
    document.getElementById('siteName').textContent = CFG.siteName || '杏仁的碎碎念';
    document.getElementById('siteSubtitle').textContent = CFG.subtitle || '欢迎来到杏仁的小窝 ✿';
    document.title = CFG.siteName || '杏仁的碎碎念';

    if (!initCloudbase()) {
      $('#noteFeed').innerHTML =
        '<div class="feed-empty">⚠️ 还没配置云开发环境<br>请打开 <b>js/config.js</b>，填好 cloudbaseEnv（环境 ID）</div>';
      $('#guestEmpty').hidden = false;
      $('#guestEmpty').textContent = '⚠️ 还没配置云开发环境，请先配置再分享哦';
      return;
    }

    // 匿名登录
    try {
      await ensureAuth();
    } catch (e) {
      $('#noteFeed').innerHTML =
        '<div class="feed-empty">⚠️ 匿名登录失败<br>请到云开发控制台「登录方式」里开启「匿名登录」</div>';
      $('#guestEmpty').hidden = false;
      $('#guestEmpty').textContent = '⚠️ 匿名登录失败，请检查控制台配置';
      console.error(e);
      return;
    }

    try { state.isAdmin = sessionStorage.getItem('xingren_admin') === '1'; } catch (e) {}

    const rememberedName = ls.get('xingren_guest_name') || '';
    if (rememberedName) $('#guestName').value = rememberedName;
    const rememberedAvatar = ls.get('xingren_guest_avatar');
    if (rememberedAvatar) {
      resolveFileUrls([rememberedAvatar]).then((m) => setAvatarPreview($('#guestAvatarPreview'), m.get(rememberedAvatar), false));
    } else {
      setAvatarPreview($('#guestAvatarPreview'), rememberedName || '友', true);
    }

    setHeroAvatar();
    setAdmin(state.isAdmin);
    switchTab('note');
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
