/* ═══════════════════════════════════════════════════════════
   🥒 합동 비서실 — app.js
   실시간 공유: Firebase Realtime Database (설정 시) / 로컬 폴백
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ────────── 상수 ────────── */
  const STATE_KEY = 'pickle-office-state-v2';
  const ME_KEY = 'pickle-office-me-v1';
  const CFG_KEY = 'pickle-office-firebase-cfg-v1';

  const ROOMS = [
    { id: 'meeting', name: '회의실', emoji: '📋' },
    { id: 'work',    name: '작업실', emoji: '🛠️' },
    { id: 'office',  name: '오피스', emoji: '🖥️' },
    { id: 'lounge',  name: '라운지', emoji: '☕' },
    { id: 'lobby',   name: '현관',   emoji: '🚪' }
  ];

  const STATUSES = [
    { id: 'working', label: '근무 중', emoji: '💻' },
    { id: 'meeting', label: '회의 중', emoji: '📋' },
    { id: 'break',   label: '휴식',   emoji: '☕' },
    { id: 'away',    label: '외출',   emoji: '🚶' },
    { id: 'off',     label: '퇴근',   emoji: '🌙' }
  ];

  const COLORS = ['#8b5cf6', '#f472b6', '#22b8a6', '#f59e0b', '#3b82f6',
                  '#ef4444', '#10b981', '#6366f1', '#ec4899', '#84cc16'];

  /* ────────── 유틸 ────────── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  function esc(v) {
    return String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function uid(p) {
    return (p || 'k') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function nowMs() { return Date.now(); }
  function clockOf(ts) {
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function dayOf(ts) {
    const d = new Date(ts);
    if (isNaN(d)) return '';
    const t = new Date();
    const sameDay = d.toDateString() === t.toDateString();
    if (sameDay) return '오늘 ' + clockOf(ts);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + clockOf(ts);
  }
  function isOnline(ts) { return !!ts && (nowMs() - ts) < 180000; }

  function setPath(obj, path, val) {
    const parts = path.split('/').filter(Boolean);
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof o[parts[i]] !== 'object' || o[parts[i]] === null) o[parts[i]] = {};
      o = o[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (val === null || val === undefined) delete o[last];
    else o[last] = val;
  }
  function getPath(obj, path) {
    return path.split('/').filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), obj);
  }
  function sortedEntries(map, orderField) {
    return Object.keys(map || {})
      .map(k => Object.assign({ id: k }, map[k]))
      .sort((a, b) => {
        if (orderField) return (a[orderField] || 0) - (b[orderField] || 0);
        return 0;
      });
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('show'), 2200);
  }

  /* ────────── 상태 ────────── */
  function blankState() {
    return { members: {}, agenda: {}, chat: {}, decisions: {}, tasks: {}, notes: {} };
  }
  function normalize(s) {
    const out = blankState();
    if (!s || typeof s !== 'object') return out;
    ['members', 'agenda', 'chat', 'decisions', 'tasks', 'notes'].forEach(k => {
      if (s[k] && typeof s[k] === 'object') out[k] = s[k];
    });
    return out;
  }

  /* ────────── 백엔드 ────────── */
  const LocalBackend = {
    kind: 'local',
    _emit: null,
    state: null,
    _bc: (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('pickle-office') : null,

    init(emit) {
      this._emit = emit;
      let raw = null;
      try { raw = localStorage.getItem(STATE_KEY); } catch (e) { /* 사파리 사생활 보호 */ }
      if (raw) {
        try { this.state = normalize(JSON.parse(raw)); } catch (e) { this.state = seedState(); }
      } else {
        this.state = seedState();
      }
      window.addEventListener('storage', e => {
        if (e.key !== STATE_KEY || !e.newValue) return;
        try { this.state = normalize(JSON.parse(e.newValue)); this._emit(this.state); } catch (err) { }
      });
      if (this._bc) {
        this._bc.onmessage = e => {
          if (!e.data || e.data.type !== 'state') return;
          this.state = normalize(e.data.payload);
          this._emit(this.state);
        };
      }
      emit(this.state);
    },
    set(path, value) {
      setPath(this.state, path, value);
      this.save();
    },
    remove(path) {
      setPath(this.state, path, null);
      this.save();
    },
    replace(state) {
      this.state = normalize(state);
      this.save();
    },
    save() {
      const json = JSON.stringify(this.state);
      try { localStorage.setItem(STATE_KEY, json); } catch (e) { }
      if (this._bc) this._bc.postMessage({ type: 'state', payload: this.state });
      this._emit(this.state);
    }
  };

  function FirebaseBackend(cfg) {
    this.kind = 'firebase';
    this.cfg = cfg;
    this._emit = null;
    this._app = null;
    this._db = null;
    this._ref = null;
  }
  FirebaseBackend.prototype.init = function (emit) {
    const self = this;
    this._emit = emit;
    loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')
      .then(() => loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'))
      .then(() => {
        if (!window.firebase) throw new Error('Firebase SDK를 불러오지 못했어요');
        try { self._app = firebase.initializeApp(self.cfg, 'pickle-office'); }
        catch (e) { self._app = firebase.app('pickle-office'); }
        self._db = self._app.database();
        self._ref = self._db.ref('office');
        self._ref.on('value', snap => {
          setConn('live', '🟢 실시간 연결');
          emit(normalize(snap.val()));
        }, err => {
          setConn('err', '🔴 연결 오류');
          toast('Firebase 읽기 실패: ' + err.message);
        });
        if (self._db.goOnline) self._db.goOnline();
      })
      .catch(err => {
        setConn('err', '🔴 연결 실패');
        toast(err.message || 'Firebase 연결 실패');
      });
  };
  FirebaseBackend.prototype.set = function (path, value) {
    this._ref.child(path).set(value).catch(err => toast('저장 실패: ' + err.message));
  };
  FirebaseBackend.prototype.remove = function (path) {
    this._ref.child(path).remove().catch(err => toast('삭제 실패: ' + err.message));
  };
  FirebaseBackend.prototype.replace = function () { };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector('script[src="' + src + '"]')) return resolve();
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('스크립트 로드 실패: ' + src));
      document.head.appendChild(s);
    });
  }

  /* ────────── Store ────────── */
  const Store = {
    backend: LocalBackend,
    state: blankState(),
    subs: [],
    loaded: false,
    start(backend) {
      this.backend = backend || LocalBackend;
      this.loaded = false;
      this.backend.init(st => {
        this.state = normalize(st);
        this.loaded = true;
        this.subs.forEach(fn => { try { fn(this.state); } catch (e) { console.error(e); } });
      });
    },
    sub(fn) { this.subs.push(fn); },
    set(path, value) { this.backend.set(path, value); },
    remove(path) { this.backend.remove(path); },
    /** 저장소에 내 멤버 정보가 없으면 만들어 둔다 */
    ensureMe(depth) {
      if (!me) return;
      // 실시간 저장소의 첫 스냅샷이 오기 전에 쓰면 남의 정보를 덮어쓸 수 있다
      if (!this.loaded) {
        if ((depth || 0) < 20) setTimeout(() => this.ensureMe((depth || 0) + 1), 700);
        return;
      }
      const cur = getPath(this.state, 'members/' + me.id);
      const base = {
        name: me.name, initial: me.initial, color: me.color,
        status: 'working', room: 'office', message: '', ts: nowMs(), lastSeen: nowMs()
      };
      // 이름이 없는 노드(과거 접속 흔적만 남은 경우)는 새로 채운다
      if (!cur || !cur.name) this.set('members/' + me.id, Object.assign({}, base, cur || {}));
      else this.set('members/' + me.id + '/lastSeen', nowMs());
    }
  };

  /* ────────── 내 정보 ────────── */
  let me = null;
  function loadMe() {
    try {
      const raw = localStorage.getItem(ME_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw);
      if (!v || !v.id || !v.name) return null;
      return v;
    } catch (e) { return null; }
  }
  function saveMe(v) {
    me = v;
    try { localStorage.setItem(ME_KEY, JSON.stringify(v)); } catch (e) { }
  }

  /* ────────── 예시 데이터 (로컬 첫 실행) ────────── */
  function seedState() {
    const t = nowMs();
    return {
      members: {
        m_luna:   { name: '루나', initial: 'ㄹ', color: '#f472b6', status: 'working', room: 'office',
                    message: '12월 계획 정리 중', ts: t - 80000, lastSeen: t - 1000 },
        m_momo:   { name: '디노', initial: 'ㄷ', color: '#22b8a6', status: 'meeting', room: 'meeting',
                    message: '회의 안건 모으는 중', ts: t - 70000, lastSeen: t - 30000 },
        m_toto:   { name: '코코', initial: 'ㅋ', color: '#f59e0b', status: 'break',   room: 'lounge',
                    message: '커피 한 잔 ☕', ts: t - 60000, lastSeen: t - 200000 }
      },
      agenda: {
        a1: { text: '12월 구독·고정지출 정리 계획', author: '루나', createdAt: t - 600000 },
        a2: { text: '겨울방학 아이 일정표 짜기', author: '디노', createdAt: t - 500000 },
        a3: { text: '연말 콘서트 예매 확인', author: '코코', createdAt: t - 400000 }
      },
      chat: {
        c1: { text: '구독 해지 후보 3개 먼저 뽑아 두면 좋을 것 같아요.', author: '루나', color: '#f472b6', createdAt: t - 350000 },
        c2: { text: '넵, 제가 오늘 안으로 정리할게요!', author: '디노', color: '#22b8a6', createdAt: t - 300000 },
        c3: { text: '아이 학원 시간표는 제가 확인해서 공유할게요 🙂', author: '코코', color: '#f59e0b', createdAt: t - 200000 }
      },
      decisions: {
        d1: { text: '안 쓰는 구독 3개 해지 후보 정리하기', done: false, author: '루나', createdAt: t - 260000 },
        d2: { text: '방학 일정표는 다음 주 화요일까지', done: true, author: '디노', createdAt: t - 250000 }
      },
      tasks: {
        t1: { text: '12월 카드 캐시백 이벤트 확인', status: 'todo', assignee: 'm_luna', createdAt: t - 240000 },
        t2: { text: '겨울방학 특강 신청 결과 확인', status: 'todo', assignee: 'm_momo', createdAt: t - 230000 },
        t3: { text: '구독 해지 후보 목록 만들기', status: 'doing', assignee: 'm_luna', createdAt: t - 220000 },
        t4: { text: '연말 콘서트 예매 좌석 확인', status: 'done', assignee: 'm_toto', createdAt: t - 210000 }
      },
      notes: {
        n1: { text: '구독 정리 체크리스트', url: '', author: '루나', createdAt: t - 190000 },
        n2: { text: '대전학생교육문화원 겨울특강', url: 'https://dsecc.djsch.kr', author: '코코', createdAt: t - 180000 }
      }
    };
  }

  /** 예시 데이터를 현재 저장소(로컬/실시간) 모두에 채워 넣다 */
  function fillDemo() {
    const s = seedState();
    Object.keys(s).forEach(sec => {
      Object.keys(s[sec] || {}).forEach(id => Store.set(sec + '/' + id, s[sec][id]));
    });
  }

  /* ────────── 연결 표시 ────────── */
  function setConn(kind, text) {
    const b = $('#connBadge');
    b.className = 'conn-badge ' + (kind === 'live' ? 'live' : kind === 'err' ? 'err' : 'local');
    b.textContent = text;
  }

  /* ────────── 렌더: 공통 ────────── */
  function renderHeader(state) {
    const chip = $('#meChip');
    if (me) {
      const m = getPath(state, 'members/' + me.id) || me;
      chip.innerHTML =
        '<span class="mini" style="background:' + esc(m.color || me.color) + '">' + esc(m.initial || me.initial) + '</span>' +
        '<span>' + esc(m.name || me.name) + '</span>';
    } else {
      chip.innerHTML = '<span class="mini" style="background:#c9d3bf">?</span><span>입장하기</span>';
    }
  }

  function renderBanner() {
    const b = $('#modeBanner');
    if (!b) return;
    if (Store.backend.kind === 'firebase') { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = '<span>🥒</span><span><b>로컬 모드로 미리 보는 중이에요.</b> 예시 피클 4명과 예시 데이터가 들어 있어요. ' +
      '⚙️ 설정에서 Firebase를 연결하면 다른 기기·다른 피클과 실제로 실시간 공유됩니다.</span>';
  }

  /* ────────── 렌더: 오피스 맵 ────────── */
  const FURN = {
    meeting: '<div class="furn table" style="left:20%;top:56%;width:60%;height:30%"></div>',
    work: '<div class="furn desk" style="left:10%;top:62%;width:16%;height:22%"></div>' +
          '<div class="furn desk" style="left:42%;top:62%;width:16%;height:22%"></div>' +
          '<div class="furn desk" style="left:74%;top:62%;width:16%;height:22%"></div>',
    office: '<div class="furn desk" style="left:10%;top:84%;width:15%;height:12%"></div>' +
            '<div class="furn desk" style="left:32%;top:84%;width:15%;height:12%"></div>' +
            '<div class="furn desk" style="left:54%;top:84%;width:15%;height:12%"></div>' +
            '<div class="furn desk" style="left:76%;top:84%;width:15%;height:12%"></div>',
    lounge: '<div class="furn sofa" style="left:16%;top:70%;width:66%;height:20%"></div>',
    lobby: '<div class="furn mat" style="left:30%;top:62%;width:40%;height:26%"></div>'
  };

  /** 지도는 멤버의 보이는 정보가 바뀔 때만 다시 그린다 (잦은 재렌더로 클릭이 씹히는 것 방지) */
  function mapSignature(state) {
    return Object.keys(state.members || {}).sort().map(id => {
      const m = state.members[id] || {};
      return [id, m.name, m.initial, m.color, m.status, m.room, m.message, isOnline(m.lastSeen) ? 1 : 0].join('|');
    }).join(';');
  }

  function renderMap(state) {
    const plan = $('#floorplan');
    const sig = mapSignature(state);
    if (plan.dataset.sig === sig) return;
    plan.dataset.sig = sig;

    const members = sortedEntries(state.members);
    const mine = me ? state.members[me.id] : null;

    plan.innerHTML = ROOMS.map(room => {
      const inRoom = members.filter(m => (m.room || 'office') === room.id);
      return '<div class="room" id="room-' + room.id + '" data-room="' + room.id + '">' +
        '<div class="room-label">' + room.emoji + ' ' + room.name +
        ' <span class="room-count">' + (inRoom.length || '') + '</span></div>' +
        (FURN[room.id] || '') +
        inRoom.map(m => pickleHtml(m, mine)).join('') +
        '</div>';
    }).join('');

    // 내 캐릭터가 있는 방 표시
    if (mine && mine.room) {
      const r = $('#room-' + mine.room);
      if (r) r.classList.add('me-room');
    }

    $$('.pickle', plan).forEach(btn => {
      btn.addEventListener('click', () => openMemberModal(btn.dataset.id));
    });
  }

  function pickleHtml(m, mine) {
    const h = hash(m.id + (m.name || ''));
    const left = 15 + (h % 70);                  // 15~85%
    const top = 32 + ((h >> 8) % 46);            // 32~78%
    const st = STATUSES.find(s => s.id === m.status) || STATUSES[0];
    const isMe = mine && (m.id === me.id);
    const online = isOnline(m.lastSeen);
    return '<button class="pickle' + (isMe ? ' is-me' : '') + '" data-id="' + esc(m.id) + '" ' +
      'style="left:' + left + '%;top:' + top + '%;--c:' + esc(m.color || '#8b5cf6') + '" ' +
      'title="' + esc(m.name) + ' · ' + st.label + (m.message ? ' · ' + esc(m.message) : '') + '">' +
      '<span class="pk-avatar">' + esc(m.initial || 'ㅅ') +
        '<span class="pk-status" title="' + st.label + '">' + st.emoji + '</span>' +
        (online ? '<span class="pk-status" style="right:auto;left:-7px;font-size:8px;color:#43a86a">●</span>' : '') +
      '</span>' +
      '<span class="pk-name">' + esc(m.name) + '</span>' +
      (m.message ? '<span class="pk-msg">' + esc(m.message) + '</span>' : '') +
      '</button>';
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  /* ────────── 렌더: 회의실 ────────── */
  function renderMeeting(state) {
    // 안건
    const agenda = sortedEntries(state.agenda).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    $('#agendaCount').textContent = agenda.length;
    $('#agendaEmpty').hidden = agenda.length > 0;
    $('#agendaList').innerHTML = agenda.map(a =>
      '<li class="' + (a.done ? 'done' : '') + '" data-id="' + esc(a.id) + '">' +
        '<button class="tick" type="button" aria-pressed="' + (a.done ? 'true' : 'false') + '" data-act="toggle-agenda" aria-label="완료 표시">✓</button>' +
        '<div class="li-text">' + esc(a.text) +
          '<div class="li-meta">' + esc(a.author || '') + ' · ' + dayOf(a.createdAt) + '</div>' +
        '</div>' +
        '<button class="x" type="button" data-act="del-agenda" aria-label="삭제">✕</button>' +
      '</li>').join('');

    // 의견
    const chat = sortedEntries(state.chat).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    $('#chatCount').textContent = chat.length;
    $('#chatEmpty').hidden = chat.length > 0;
    const list = $('#chatList');
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.innerHTML = chat.map(c =>
      '<div class="msg">' +
        '<span class="mini" style="background:' + esc(c.color || '#8b5cf6') + '">' + esc((c.author || '?').slice(0, 1)) + '</span>' +
        '<div class="msg-body">' +
          '<div class="msg-top"><b>' + esc(c.author || '') + '</b><span>' + dayOf(c.createdAt) + '</span>' +
            '<button class="x" type="button" data-act="del-chat" data-id="' + esc(c.id) + '" aria-label="삭제" style="margin-left:auto">✕</button>' +
          '</div>' +
          '<div class="msg-text">' + esc(c.text) + '</div>' +
        '</div>' +
      '</div>').join('');
    if (atBottom) list.scrollTop = list.scrollHeight;

    // 결정사항
    const dec = sortedEntries(state.decisions).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    $('#decisionCount').textContent = dec.length;
    $('#decisionEmpty').hidden = dec.length > 0;
    $('#decisionList').innerHTML = dec.map(d =>
      '<li class="' + (d.done ? 'done' : '') + '" data-id="' + esc(d.id) + '">' +
        '<button class="tick" type="button" aria-pressed="' + (d.done ? 'true' : 'false') + '" data-act="toggle-decision" aria-label="완료 표시">✓</button>' +
        '<div class="li-text">' + esc(d.text) +
          '<div class="li-meta">' + esc(d.author || '') + '</div>' +
        '</div>' +
        '<button class="x" type="button" data-act="del-decision" aria-label="삭제">✕</button>' +
      '</li>').join('');
  }

  /* ────────── 렌더: 작업실 ────────── */
  function renderWork(state) {
    const members = sortedEntries(state.members);
    const tasks = sortedEntries(state.tasks).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    ['todo', 'doing', 'done'].forEach(st => {
      const col = $('#col-' + st);
      const mineTasks = tasks.filter(t => (t.status || 'todo') === st);
      const badge = $('[data-count="' + st + '"]');
      if (badge) badge.textContent = mineTasks.length;
      col.innerHTML = mineTasks.map(t => taskHtml(t, members)).join('') ||
        '<p class="empty" style="padding:10px 4px">여기는 비어 있어요</p>';
    });

    // 드래그 & 드롭
    $$('.task', $('#kanban')).forEach(card => {
      card.addEventListener('dragstart', e => {
        card.classList.add('dragging');
        e.dataTransfer.setData('text/plain', card.dataset.id);
        e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
    });

    // 메모 보드
    const notes = sortedEntries(state.notes).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    $('#noteCount').textContent = notes.length;
    $('#noteEmpty').hidden = notes.length > 0;
    $('#noteList').innerHTML = notes.map(n =>
      '<div class="note" data-id="' + esc(n.id) + '">' +
        '<button class="x" type="button" data-act="del-note" aria-label="삭제">✕</button>' +
        '<div class="note-text">' + esc(n.text) + '</div>' +
        (n.url ? '<a href="' + esc(safeUrl(n.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(n.url) + '</a>' : '') +
        '<div class="note-meta">' + esc(n.author || '') + ' · ' + dayOf(n.createdAt) + '</div>' +
      '</div>').join('');
  }

  function safeUrl(u) {
    const s = String(u || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    return 'https://' + s.replace(/^\/+/, '');
  }

  function taskHtml(t, members) {
    const st = t.status || 'todo';
    const opts = ['<option value="">담당 미지정</option>'].concat(
      members.map(m => '<option value="' + esc(m.id) + '"' + (t.assignee === m.id ? ' selected' : '') + '>' +
        esc(m.name) + '</option>')
    ).join('');
    const idx = ['todo', 'doing', 'done'].indexOf(st);
    return '<div class="task" draggable="true" data-id="' + esc(t.id) + '" data-status="' + st + '">' +
      '<div class="task-text">' + esc(t.text) + '</div>' +
      '<div class="task-foot">' +
        '<select class="assignee" data-act="assign" aria-label="담당 피클">' + opts + '</select>' +
        '<span class="task-actions">' +
          (idx > 0 ? '<button type="button" data-act="move-back" aria-label="이전 단계로">◀</button>' : '') +
          (idx < 2 ? '<button type="button" data-act="move-fwd" aria-label="다음 단계로">▶</button>' : '') +
          '<button type="button" class="del" data-act="del-task" aria-label="삭제">✕</button>' +
        '</span>' +
      '</div>' +
    '</div>';
  }

  /* ────────── 전체 렌더 ────────── */
  function render(state) {
    try {
      renderHeader(state);
      renderBanner();
      renderMap(state);
      renderMeeting(state);
      renderWork(state);
    } catch (e) { window.__err = String(e && e.stack || e); console.error(e); }
  }

  /* ────────── 모달 ────────── */
  function showModal(inner, opts) {
    opts = opts || {};
    $('#modalRoot').innerHTML =
      '<div class="modal-back"' + (opts.locked ? '' : ' data-close="1"') + '>' +
        '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' + inner + '</div>' +
      '</div>';
  }
  function closeModal() { $('#modalRoot').innerHTML = ''; }

  document.addEventListener('click', e => {
    const back = e.target.closest ? e.target.closest('.modal-back[data-close="1"]') : null;
    if (back && e.target === back) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#modalRoot').innerHTML) { closeModal(); }
  });

  /* ────────── 입장 / 프로필 ────────── */
  function openSetupModal(firstTime) {
    const mineNow = me ? getPath(Store.state, 'members/' + me.id) : null;
    const draft = {
      name: (me && me.name) || '',
      initial: (me && me.initial) || '',
      color: (me && me.color) || COLORS[Math.floor(Math.random() * COLORS.length)],
      status: (mineNow && mineNow.status) || 'working',
      room: (mineNow && mineNow.room) || 'office',
      message: (mineNow && mineNow.message) || ''
    };
    showModal(
      '<h2>' + (firstTime ? '🥒 합동 비서실에 입장' : '내 프로필') + '</h2>' +
      '<p class="sub">이름과 이니셜, 색을 정하면 평면도에 내 피클 캐릭터가 생겨요.<br>' +
        '다른 피클에게는 이 페이지 링크를 그대로 보내면 됩니다.</p>' +
      '<div class="field"><label for="fName">이름</label>' +
        '<input id="fName" type="text" maxlength="12" placeholder="예) 스텔라" value="' + esc(draft.name) + '"></div>' +
      '<div class="field"><label for="fInitial">이니셜 (1글자)</label>' +
        '<input id="fInitial" type="text" maxlength="2" placeholder="예) ㅅ" value="' + esc(draft.initial) + '"></div>' +
      '<div class="field"><label>색상</label><div class="swatches" id="fColors">' +
        COLORS.map(c => '<button type="button" class="swatch" data-color="' + c + '" style="background:' + c + '" ' +
          'aria-pressed="' + (c === draft.color) + '" aria-label="색 ' + c + '"></button>').join('') +
      '</div></div>' +
      '<div class="field"><label>지금 상태</label><div class="chips" id="fStatus">' +
        STATUSES.map(s => '<button type="button" class="chip" data-status="' + s.id + '" aria-pressed="' +
          (s.id === draft.status) + '">' + s.emoji + ' ' + s.label + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>있는 방</label><div class="chips" id="fRoom">' +
        ROOMS.map(r => '<button type="button" class="chip" data-room="' + r.id + '" aria-pressed="' +
          (r.id === draft.room) + '">' + r.emoji + ' ' + r.name + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label for="fMsg">한줄 상태메시지 (선택)</label>' +
        '<input id="fMsg" type="text" maxlength="60" placeholder="예) 오늘은 정리 정돈 중" value="' + esc(draft.message) + '"></div>' +
      '<div class="modal-actions">' +
        (me ? '<button class="btn ghost left" type="button" id="fLeave">퇴장하기</button>' : '') +
        '<button class="btn" type="button" id="fCancel">취소</button>' +
        '<button class="btn primary" type="button" id="fSave">' + (firstTime ? '입장하기' : '저장') + '</button>' +
      '</div>',
      { locked: firstTime }
    );

    const nameEl = $('#fName');
    nameEl.focus();

    $('#fColors').addEventListener('click', e => {
      const b = e.target.closest('[data-color]'); if (!b) return;
      draft.color = b.dataset.color;
      $$('#fColors .swatch').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    });
    $('#fStatus').addEventListener('click', e => {
      const b = e.target.closest('[data-status]'); if (!b) return;
      draft.status = b.dataset.status;
      $$('#fStatus .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    });
    $('#fRoom').addEventListener('click', e => {
      const b = e.target.closest('[data-room]'); if (!b) return;
      draft.room = b.dataset.room;
      $$('#fRoom .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    });
    $('#fCancel').addEventListener('click', closeModal);
    $('#fSave').addEventListener('click', () => {
      const name = nameEl.value.trim();
      if (!name) { toast('이름을 적어 주세요'); nameEl.focus(); return; }
      let initial = $('#fInitial').value.trim();
      if (!initial) initial = name.slice(0, 1);
      const msg = $('#fMsg').value.trim();

      const isNew = !me;
      const id = me ? me.id : uid('m_');
      saveMe({ id: id, name: name, initial: initial, color: draft.color });

      if (isNew) {
        Store.set('members/' + id, {
          name: name, initial: initial, color: draft.color,
          status: draft.status, room: draft.room, message: msg,
          ts: nowMs(), lastSeen: nowMs()
        });
      } else {
        const cur = getPath(Store.state, 'members/' + id) || {};
        Store.set('members/' + id, Object.assign({}, cur, {
          name: name, initial: initial, color: draft.color,
          status: draft.status, room: draft.room,
          message: msg !== '' ? msg : (cur.message || ''),
          lastSeen: nowMs()
        }));
      }
      closeModal();
      toast(isNew ? name + ' 님, 입장 완료! 🥒' : '프로필을 저장했어요');
    });
    const leaveBtn = $('#fLeave');
    if (leaveBtn) leaveBtn.addEventListener('click', () => {
      if (!confirm('비서실에서 내 캐릭터를 지울까요? 이 기기의 입장 정보도 지워집니다.')) return;
      Store.remove('members/' + me.id);
      me = null;
      try { localStorage.removeItem(ME_KEY); } catch (e) { }
      closeModal();
      render(Store.state);
      openSetupModal(true);
    });
  }

  /* ────────── 캐릭터 상세 ────────── */
  function openMemberModal(id) {
    const m = getPath(Store.state, 'members/' + id);
    if (!m) { toast('이미 나간 피클이에요'); return; }
    const isMe = me && me.id === id;
    if (isMe) { openSetupModal(false); return; }

    const st = STATUSES.find(s => s.id === m.status) || STATUSES[0];
    const room = ROOMS.find(r => r.id === (m.room || 'office')) || ROOMS[2];
    showModal(
      '<h2><span class="mini" style="display:inline-grid;vertical-align:middle;margin-right:8px;background:' + esc(m.color || '#8b5cf6') + '">' +
        esc(m.initial || 'ㅅ') + '</span>' + esc(m.name) + '</h2>' +
      '<p class="sub">' + (isOnline(m.lastSeen) ? '🟢 지금 접속 중 · ' : '⚪ 최근 접속 ' + dayOf(m.lastSeen || m.ts) + ' · ') + '</p>' +
      '<div class="kv">' +
        '<div><b>상태</b> · ' + st.emoji + ' ' + st.label + '</div>' +
        '<div><b>있는 방</b> · ' + room.emoji + ' ' + room.name + '</div>' +
        '<div><b>한줄 메시지</b> · ' + (m.message ? esc(m.message) : '—') + '</div>' +
      '</div>' +
      '<p class="hint">상태·메시지·자리 이동은 그 피클 본인만 바꿀 수 있어요.</p>' +
      '<div class="modal-actions"><button class="btn" type="button" data-close-modal>닫기</button></div>'
    );
    const btn = $('[data-close-modal]');
    if (btn) btn.addEventListener('click', closeModal);
  }

  /* ────────── 설정 ────────── */
  function openSettings() {
    const cfg = loadCfg();
    const cfgText = cfg ? JSON.stringify(cfg, null, 2) : '';
    showModal(
      '<h2>⚙️ 설정</h2>' +
      '<p class="sub">연결 상태: <b>' + (Store.backend.kind === 'firebase' ? '실시간(여러 기기 공유)' : '로컬(이 브라우저 탭끼리만)') + '</b></p>' +

      '<div class="field"><label>이 페이지 링크 (다른 피클에게 보내기)</label>' +
        '<div class="copy-row"><input type="text" id="shareLink" readonly value="' + esc(location.href.split('#')[0]) + '">' +
        '<button class="btn" type="button" id="copyLink">복사</button></div>' +
        '<p class="hint">같은 Firebase에 연결된 페이지 링크여야 서로의 변화가 보입니다.</p>' +
      '</div>' +

      '<div class="divider"></div>' +

      '<div class="field"><label>Firebase Realtime Database 설정 (JSON)</label>' +
        '<textarea id="cfgText" placeholder=\'{"databaseURL":"https://xxx-default-rtdb.firebaseio.com"}\'>' + esc(cfgText) + '</textarea>' +
        '<p class="hint">Firebase 콘솔 → 프로젝트 설정 → 내 앱 → SDK 설정에 있는 값을 붙여넣고 [연결]을 누르면 새로고침 없이 실시간 모드로 바뀝니다.</p>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn ghost left" type="button" id="fillDemo">예시 데이터 채우기</button>' +
        '<button class="btn ghost" type="button" id="resetLocal">예시 데이터 지우기</button>' +
        '<button class="btn danger" type="button" id="useLocal">로컬 모드</button>' +
        '<button class="btn primary" type="button" id="saveCfg">연결</button>' +
      '</div>' +
      '<div class="divider"></div>' +
      '<p class="kv"><b>Firebase 규칙 예시</b><br>' +
        '<code>{"rules":{".read":true,".write":true}}</code><br>' +
        '공유 페이지용으로 열어 둔 규칙입니다. 링크를 아는 사람은 누구나 읽고 쓸 수 있으니, 민감한 내용은 올리지 마세요.</p>',
      { wide: true }
    );

    $('#copyLink').addEventListener('click', () => {
      const input = $('#shareLink');
      input.select();
      (navigator.clipboard ? navigator.clipboard.writeText(input.value) : Promise.reject())
        .then(() => toast('링크를 복사했어요'))
        .catch(() => { try { document.execCommand('copy'); toast('링크를 복사했어요'); } catch (e) { toast('복사가 안 되면 직접 선택해 주세요'); } });
    });
    $('#saveCfg').addEventListener('click', () => {
      const raw = $('#cfgText').value.trim();
      if (!raw) { toast('설정 값을 붙여넣어 주세요'); return; }
      const m = raw.match(/\{[\s\S]*\}/);
      let parsed = null;
      try { parsed = JSON.parse(m ? m[0] : raw); } catch (e) { toast('JSON 형식을 확인해 주세요'); return; }
      if (!parsed.databaseURL) { toast('databaseURL 이 필요해요'); return; }
      try { localStorage.setItem(CFG_KEY, JSON.stringify(parsed)); } catch (e) { }
      closeModal();
      toast('실시간 모드로 연결합니다…');
      startWithConfig(parsed);
    });
    $('#useLocal').addEventListener('click', () => {
      try { localStorage.removeItem(CFG_KEY); } catch (e) { }
      closeModal();
      setConn('local', '🟡 로컬 모드');
      Store.start(LocalBackend);
      Store.ensureMe();
      toast('로컬 모드로 전환했어요');
    });
    $('#resetLocal').addEventListener('click', () => {
      if (!confirm('예시 데이터를 지우고 빈 비서실로 시작할까요? (내 캐릭터는 유지)')) return;
      const fresh = blankState();
      if (me) {
        const cur = getPath(Store.state, 'members/' + me.id);
        if (cur) fresh.members[me.id] = cur;
      }
      if (Store.backend.kind === 'local') {
        LocalBackend.replace(fresh);
      } else {
        ['agenda', 'chat', 'decisions', 'tasks', 'notes'].forEach(sec => {
          Object.keys(Store.state[sec] || {}).forEach(id => Store.remove(sec + '/' + id));
        });
        Object.keys(Store.state.members || {}).forEach(id => {
          if (!me || id !== me.id) Store.remove('members/' + id);
        });
      }
      closeModal();
      render(Store.state);
    });
    $('#fillDemo').addEventListener('click', () => {
      if (!confirm('예시 피클 3명과 예시 안건·할 일을 채워 볼까요? 화면을 익힌 뒤 [예시 데이터 지우기]로 정리할 수 있어요.')) return;
      fillDemo();
      closeModal();
      toast('예시 데이터를 채웠어요 🥒');
    });
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (raw) { const v = JSON.parse(raw); if (v && v.databaseURL) return v; }
    } catch (e) { }
    const w = window.PICKLE_FIREBASE_CONFIG;
    if (w && w.databaseURL) return w;
    return null;
  }

  function startWithConfig(cfg) {
    setConn('local', '🟡 연결 중…');
    const fb = new FirebaseBackend(cfg);
    Store.start(fb);
    setTimeout(() => { Store.ensureMe(); }, 1200);
  }

  /* ────────── 폼 / 액션 바인딩 ────────── */
  function bindActions() {
    // 탭
    $$('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        $$('.tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        $$('.view').forEach(v => v.classList.remove('active'));
        const view = $('#view-' + tab.dataset.tab);
        if (view) view.classList.add('active');
      });
    });

    $('#meChip').addEventListener('click', () => openSetupModal(!me));
    $('#settingsBtn').addEventListener('click', openSettings);

    // 회의실 — 안건
    $('#agendaForm').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('#agendaInput');
      const text = input.value.trim();
      if (!text) return;
      Store.set('agenda/' + uid('a_'), { text: text, author: who(), color: myColor(), createdAt: nowMs() });
      input.value = '';
      touch();
    });

    // 회의실 — 의견
    $('#chatForm').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('#chatInput');
      const text = input.value.trim();
      if (!text) return;
      Store.set('chat/' + uid('c_'), { text: text, author: who(), color: myColor(), createdAt: nowMs() });
      input.value = '';
      touch();
    });

    // 회의실 — 결정사항
    $('#decisionForm').addEventListener('submit', e => {
      e.preventDefault();
      const input = $('#decisionInput');
      const text = input.value.trim();
      if (!text) return;
      Store.set('decisions/' + uid('d_'), { text: text, author: who(), done: false, createdAt: nowMs() });
      input.value = '';
      touch();
    });

    // 작업실 — 카드 추가
    $$('[data-add]').forEach(form => {
      form.addEventListener('submit', e => {
        e.preventDefault();
        const input = form.querySelector('input');
        const text = input.value.trim();
        if (!text) return;
        Store.set('tasks/' + uid('t_'), {
          text: text, status: form.dataset.add, assignee: '', createdAt: nowMs()
        });
        input.value = '';
        touch();
      });
    });

    // 작업실 — 메모
    $('#noteForm').addEventListener('submit', e => {
      e.preventDefault();
      const text = $('#noteText').value.trim();
      const url = $('#noteUrl').value.trim();
      if (!text && !url) return;
      Store.set('notes/' + uid('n_'), { text: text, url: url, author: who(), createdAt: nowMs() });
      $('#noteText').value = '';
      $('#noteUrl').value = '';
      touch();
    });

    // 위임 클릭 액션
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      const li = el.closest('[data-id]');
      const id = (li && li.dataset.id) || el.dataset.id;

      if (act === 'toggle-agenda') {
        const cur = getPath(Store.state, 'agenda/' + id);
        if (cur) { Store.set('agenda/' + id + '/done', !cur.done); touch(); }
      } else if (act === 'del-agenda') {
        Store.remove('agenda/' + id); touch();
      } else if (act === 'toggle-decision') {
        const cur = getPath(Store.state, 'decisions/' + id);
        if (cur) { Store.set('decisions/' + id + '/done', !cur.done); touch(); }
      } else if (act === 'del-decision') {
        Store.remove('decisions/' + id); touch();
      } else if (act === 'del-chat') {
        Store.remove('chat/' + id); touch();
      } else if (act === 'del-note') {
        Store.remove('notes/' + id); touch();
      } else if (act === 'del-task') {
        Store.remove('tasks/' + id); touch();
      } else if (act === 'move-fwd' || act === 'move-back') {
        const cur = getPath(Store.state, 'tasks/' + id);
        if (!cur) return;
        const order = ['todo', 'doing', 'done'];
        let i = order.indexOf(cur.status || 'todo');
        i = act === 'move-fwd' ? Math.min(2, i + 1) : Math.max(0, i - 1);
        Store.set('tasks/' + id + '/status', order[i]);
        touch();
      }
    });

    // 담당 변경 (select)
    document.addEventListener('change', e => {
      const sel = e.target.closest('select[data-act="assign"]');
      if (!sel) return;
      const card = sel.closest('[data-id]');
      if (!card) return;
      Store.set('tasks/' + card.dataset.id + '/assignee', sel.value);
      touch();
    });

    // 드래그 & 드롭
    $$('.kcol').forEach(col => {
      col.addEventListener('dragover', e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.style.background = '#eff5e6';
      });
      col.addEventListener('dragleave', () => { col.style.background = ''; });
      col.addEventListener('drop', e => {
        e.preventDefault();
        col.style.background = '';
        const id = e.dataTransfer.getData('text/plain');
        if (!id) return;
        Store.set('tasks/' + id + '/status', col.dataset.status);
        touch();
      });
    });
  }

  function who() { return me ? me.name : '익명 피클'; }
  function myColor() { return me ? me.color : '#8b5cf6'; }

  /** 내 접속 시각 갱신 (실시간 접속 표시) */
  let lastTouch = 0;
  function touch() {
    if (!me) return;
    if (nowMs() - lastTouch < 20000) return;
    const cur = getPath(Store.state, 'members/' + me.id);
    if (!cur || !cur.name) return;   // 아직 내 캐릭터가 없으면 만들지 않는다
    lastTouch = nowMs();
    Store.set('members/' + me.id + '/lastSeen', nowMs());
  }

  /* ────────── 시작 ────────── */
  function boot() {
    bindActions();
    me = loadMe();

    // 렌더 구독을 먼저 등록해야 첫 emit 에서 바로 그려진다
    Store.subs.push(render);

    // 연결을 기다리는 동안 빈 화면 대신 자리 표시를 보여 준다
    renderHeader(Store.state);
    $('#floorplan').innerHTML = '<div class="loading"><span class="dot"></span><span>비서실 문 여는 중…</span></div>';

    const cfg = loadCfg();
    if (cfg) {
      setConn('local', '🟡 연결 중…');
      Store.start(new FirebaseBackend(cfg));
      setTimeout(() => Store.ensureMe(), 1400);
      // 12초 안에 첫 데이터가 안 오면 안내 + 다시 시도 버튼
      setTimeout(() => {
        if (Store.loaded) return;
        setConn('local', '🟡 연결 지연');
        const plan = $('#floorplan');
        if (plan.dataset.sig) return;
        plan.innerHTML = '<div class="loading"><span class="dot"></span>' +
          '<span>실시간 연결이 조금 느려요. 잠시만 기다려 주세요…</span>' +
          '<button class="btn small" type="button" id="retryBtn">다시 시도</button></div>';
        const rb = $('#retryBtn');
        if (rb) rb.addEventListener('click', () => location.reload());
      }, 12000);
    } else {
      setConn('local', '🟡 로컬 모드');
      Store.start(LocalBackend);
      Store.ensureMe();
    }

    // 30초마다 접속 표시 갱신 + 내 lastSeen 유지
    setInterval(() => {
      renderMap(Store.state);
      touch();
    }, 30000);

    if (!me) setTimeout(() => openSetupModal(true), 350);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 디버그용
  window.__office = { Store: Store, get me() { return me; } };
})();
