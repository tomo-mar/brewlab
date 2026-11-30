(function () {
  'use strict';

  // ==========================================
  // 1. アプリ状態管理
  // ==========================================
  const state = {
    recipes: [],
    deletedIds: {},
    deletedLogIds: {},
    payloadUpdatedAt: null,
    view: 'list', // 'list' | 'detail' | 'edit'
    selectedRecipeId: null,
    roastFilter: 'すべて',
    copyLogLimit: '3', // '3' | 'all'
    wakeLock: null,
    wakeLockActive: false,
    wakeLockDesired: false,
    editDraft: null,
    editDraftFromAI: false,
    includeJsonInPrompt: true,
    aiImportTargetRecipeId: null,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    syncStatus: 'idle', // 'idle' | 'syncing' | 'synced' | 'pending' | 'error'
    syncMessage: '',
    storageInfo: {
      engine: 'IndexedDB + localStorage',
      persisted: false,
      usageBytes: null,
      quotaBytes: null
    },
    deferredInstallPrompt: null,
    swWaitingWorker: null,
    modalOpen: null // null | 'log' | 'backup' | 'ai-import'
  };

  let syncDebounceTimer = null;

  function buildCurrentPayload() {
    return {
      version: BrewStorage.SCHEMA_VERSION,
      updatedAt: state.payloadUpdatedAt || new Date().toISOString(),
      recipes: state.recipes,
      deletedIds: state.deletedIds,
      deletedLogIds: state.deletedLogIds
    };
  }

  function applyPayloadToState(payload) {
    state.recipes = Array.isArray(payload.recipes) ? payload.recipes : [];
    state.deletedIds = payload.deletedIds && typeof payload.deletedIds === 'object' ? payload.deletedIds : {};
    state.deletedLogIds = payload.deletedLogIds && typeof payload.deletedLogIds === 'object' ? payload.deletedLogIds : {};
    state.payloadUpdatedAt = payload.updatedAt || new Date().toISOString();
  }

  async function saveData(options = {}) {
    try {
      const saved = await BrewStorage.savePayload(buildCurrentPayload(), options);
      state.payloadUpdatedAt = saved.updatedAt;
      state.storageInfo = await BrewStorage.getStorageInfo();
    } catch (err) {
      console.error('Failed to persist payload:', err);
      showToast('端末へのデータ保存中にエラーが発生しました');
    }

    if (!options.skipAutoSync) {
      scheduleAutoSync();
    }
  }

  function scheduleAutoSync() {
    const cfg = BrewGistSync.getConfig();
    if (!cfg.token || !cfg.autoSync) return;

    if (!state.isOnline) {
      BrewGistSync.saveConfig({ pendingSync: true });
      state.syncStatus = 'pending';
      renderHeaderOnly();
      return;
    }

    BrewGistSync.saveConfig({ pendingSync: true });
    state.syncStatus = 'pending';
    renderHeaderOnly();

    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      triggerSync(true);
    }, 1500);
  }

  async function triggerSync(silent = false) {
    const cfg = BrewGistSync.getConfig();
    if (!cfg.token) {
      if (!silent) showToast('GitHubトークンを設定してください');
      return;
    }
    if (!state.isOnline) {
      BrewGistSync.saveConfig({ pendingSync: true });
      state.syncStatus = 'pending';
      if (!silent) showToast('オフラインのため、オンライン復帰後に同期します');
      renderHeaderOnly();
      if (state.modalOpen === 'backup') openBackupModal();
      return;
    }
    if (state.syncStatus === 'syncing') return;

    state.syncStatus = 'syncing';
    state.syncMessage = '';
    renderHeaderOnly();
    if (state.modalOpen === 'backup') openBackupModal();

    try {
      const result = await BrewGistSync.syncNow(buildCurrentPayload());
      applyPayloadToState(result.payload);
      await BrewStorage.savePayload(result.payload, { preserveUpdatedAt: true });
      state.storageInfo = await BrewStorage.getStorageInfo();
      state.syncStatus = 'synced';
      state.syncMessage = '';

      if (!silent) {
        showToast(
          result.action === 'created'
            ? 'Private Gistを作成してバックアップしました'
            : 'クラウド（Gist）と同期しました'
        );
      }
    } catch (err) {
      console.error('Sync failed:', err);
      state.syncStatus = 'error';
      state.syncMessage = err.message || '同期に失敗しました';
      if (!silent) {
        showToast(`同期エラー: ${state.syncMessage}`);
      }
    }

    render();
    if (state.modalOpen === 'backup') openBackupModal();
  }

  // ==========================================
  // 2. ユーティリティ関数 & SVGアイコン
  // ==========================================
  const icons = {
    coffee: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M18 8h1a4 4 0 010 8h-1M2 8h16v9a4 4 0 01-4 4H6a4 4 0 01-4-4V8zM6 1v3M10 1v3M14 1v3"/></svg>`,
    back: `<svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>`,
    plus: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>`,
    edit: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>`,
    copy: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>`,
    sparkle: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"/></svg>`,
    trash: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>`,
    settings: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
    sun: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>`,
    check: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`,
    external: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>`,
    duplicate: `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"/></svg>`,
    cloud: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z"/></svg>`,
    download: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>`
  };

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getRoastBadgeStyle(roastLevel) {
    switch (roastLevel) {
      case '浅煎り': return 'bg-amber-100 text-amber-800 border-amber-200';
      case '中煎り': return 'bg-orange-100 text-orange-900 border-orange-200';
      case '中深煎り': return 'bg-espresso-200 text-espresso-800 border-espresso-300';
      case '深煎り': return 'bg-espresso-800 text-white border-espresso-900';
      default: return 'bg-stone-200 text-stone-800 border-stone-300';
    }
  }

  function formatRatio(coffee, water) {
    if (!coffee || !water) return '-';
    const r = water / coffee;
    return `1:${Number.isInteger(r) ? r : r.toFixed(1)}`;
  }

  function formatDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function showToast(message, actionHtml = '', durationMs = 4500) {
    const root = document.getElementById('toast-root');
    root.innerHTML = `
      <div class="toast-enter pointer-events-auto bg-espresso-900 text-white px-4 py-3 rounded-xl shadow-xl flex items-center justify-between gap-3 text-sm">
        <span class="leading-snug">${escapeHtml(message)}</span>
        ${actionHtml}
      </div>
    `;
    clearTimeout(window._toastTimer);
    if (durationMs > 0) {
      window._toastTimer = setTimeout(() => {
        root.innerHTML = '';
      }, durationMs);
    }
  }

  function isStandaloneMode() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  }

  // ==========================================
  // 3. 画面常時点灯（Screen Wake Lock API）
  // ==========================================
  async function acquireWakeLock() {
    const lock = await navigator.wakeLock.request('screen');
    state.wakeLock = lock;
    state.wakeLockActive = true;
    lock.addEventListener('release', () => {
      state.wakeLockActive = false;
      state.wakeLock = null;
      render();
    });
  }

  async function toggleWakeLock() {
    if (!('wakeLock' in navigator)) {
      showToast('お使いのブラウザは常時点灯機能に対応していません');
      return;
    }
    if (state.wakeLockActive && state.wakeLock) {
      state.wakeLockDesired = false;
      const lock = state.wakeLock;
      state.wakeLock = null;
      state.wakeLockActive = false;
      try {
        await lock.release();
      } catch (_) {}
      showToast('画面の常時点灯をオフにしました');
      render();
    } else {
      try {
        state.wakeLockDesired = true;
        await acquireWakeLock();
        showToast('抽出中は画面が消灯しないよう設定しました');
        render();
      } catch (err) {
        state.wakeLockDesired = false;
        state.wakeLockActive = false;
        showToast('常時点灯の有効化に失敗しました');
      }
    }
  }

  document.addEventListener('visibilitychange', async () => {
    if (state.wakeLockDesired && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
      try {
        await acquireWakeLock();
        render();
      } catch (_) {}
    }
  });

  // ==========================================
  // 4. AI相談用プレーンテキスト生成＆コピー
  // ==========================================
  function generateAIPrompt(recipe, logLimit) {
    const ratio = formatRatio(recipe.coffeeWeight, recipe.totalWater);
    let text = `以下のコーヒー抽出レシピと抽出ログをもとに、味の改善案や調整のアドバイスをください。\n\n`;
    text += `【レシピ名】${recipe.title}\n`;
    text += `【基本条件】\n`;
    text += `- 焙煎度：${recipe.roastLevel}\n`;
    text += `- 豆量：${recipe.coffeeWeight}g / 総湯量：${recipe.totalWater}g（比率 ${ratio}）\n`;
    text += `- 挽き目：${recipe.grindSetting}${recipe.grinder ? `（${recipe.grinder}）` : ''}\n`;
    text += `- 湯温：${recipe.waterTemp}℃\n`;
    text += `- 完了目標タイム：${recipe.targetFinishTime}\n\n`;

    text += `【タイムテーブル】\n`;
    recipe.steps.forEach((s) => {
      const pourStr = s.pourAmount > 0 ? `+${s.pourAmount}g（計${s.totalAmount}g）` : `計${s.totalAmount}g`;
      text += `- ${s.timeRange} | ${s.label} | ${pourStr}${s.note ? ` | ${s.note}` : ''}\n`;
    });

    if (recipe.points && recipe.points.trim()) {
      text += `\n【ポイント・メモ】\n${recipe.points.trim()}\n`;
    }

    const logs = recipe.logs || [];
    const targetLogs = logLimit === 'all' ? logs : logs.slice(0, 3);
    text += `\n【抽出時のコメントログ${logLimit === 'all' ? '（全件）' : '（最新3件）'}】\n`;
    if (targetLogs.length === 0) {
      text += `（まだログはありません）\n`;
    } else {
      targetLogs.forEach((log, idx) => {
        text += `${idx + 1}. [${log.date}]${log.actualTime ? ` 実測 ${log.actualTime}` : ''}\n`;
        text += `   ${log.comment.replace(/\n/g, '\n   ')}\n`;
      });
    }

    text += `\n【今回相談したいこと】\n（ここに具体的な悩みや目指す味の方向性を追記してください）`;
    if (state.includeJsonInPrompt && typeof BrewAIImport !== 'undefined') {
      text += `\n\n${BrewAIImport.IMPROVEMENT_JSON_SUFFIX}`;
    }
    return text;
  }

  async function writeClipboardText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('Clipboard copy failed');
      return true;
    }
  }

  async function copyForGemini(recipeId) {
    const recipe = state.recipes.find((r) => r.id === recipeId);
    if (!recipe) return;
    const promptText = generateAIPrompt(recipe, state.copyLogLimit);
    try {
      await writeClipboardText(promptText);
      showToast(
        'Gemini相談用テキストをコピーしました！',
        `<a href="https://gemini.google.com/" target="_blank" rel="noopener" class="shrink-0 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1">Geminiを開く ${icons.external}</a>`
      );
    } catch (_) {
      showToast('コピーに失敗しました');
    }
  }

  function toggleIncludeJsonInPrompt(checked) {
    state.includeJsonInPrompt = Boolean(checked);
  }

  // ==========================================
  // 5. 画面遷移・CRUD操作
  // ==========================================
  function navigateToList() {
    state.view = 'list';
    state.selectedRecipeId = null;
    state.editDraft = null;
    state.editDraftFromAI = false;
    window.scrollTo(0, 0);
    render();
  }

  function navigateToDetail(id) {
    state.view = 'detail';
    state.selectedRecipeId = id;
    state.editDraft = null;
    state.editDraftFromAI = false;
    window.scrollTo(0, 0);
    render();
  }

  function navigateToEdit(id = null) {
    state.editDraftFromAI = false;
    if (id) {
      const target = state.recipes.find((r) => r.id === id);
      if (!target) return;
      state.editDraft = JSON.parse(JSON.stringify(target));
    } else {
      state.editDraft = {
        id: 'recipe-' + Date.now(),
        title: '',
        roastLevel: '浅煎り',
        coffeeWeight: 16,
        totalWater: 240,
        waterTemp: 88,
        grindSetting: '19click',
        grinder: 'TIMEMORE C3S',
        targetFinishTime: '2:30',
        points: '',
        updatedAt: new Date().toISOString(),
        steps: [
          { id: 's-' + Date.now() + '-1', timeRange: '0:00〜0:30', label: '1投目（蒸らし）', pourAmount: 40, totalAmount: 40, note: '' },
          { id: 's-' + Date.now() + '-2', timeRange: '0:30〜1:10', label: '2投目', pourAmount: 80, totalAmount: 120, note: '' },
          { id: 's-' + Date.now() + '-3', timeRange: '2:30', label: '抽出完了', pourAmount: 0, totalAmount: 120, note: '' }
        ],
        logs: []
      };
    }
    state.view = 'edit';
    window.scrollTo(0, 0);
    render();
  }

  async function duplicateRecipe(id) {
    const target = state.recipes.find((r) => r.id === id);
    if (!target) return;
    const copy = JSON.parse(JSON.stringify(target));
    copy.id = 'recipe-' + Date.now();
    copy.title = target.title + '（コピー）';
    copy.updatedAt = new Date().toISOString();
    copy.logs = [];
    state.recipes.unshift(copy);
    await saveData();
    showToast('レシピを複製しました（検証用に編集できます）');
    navigateToDetail(copy.id);
  }

  async function deleteRecipe(id) {
    if (!confirm('このレシピと抽出ログを完全に削除しますか？')) return;
    state.deletedIds[id] = new Date().toISOString();
    state.recipes = state.recipes.filter((r) => r.id !== id);
    await saveData();
    showToast('レシピを削除しました');
    navigateToList();
  }

  // ==========================================
  // 6. レンダリング：メインディスパッチャ
  // ==========================================
  function renderHeaderOnly() {
    const header = document.getElementById('app-header');
    if (!header) return;
    if (state.view === 'list') {
      renderListHeader(header);
    } else if (state.view === 'detail') {
      const recipe = state.recipes.find((r) => r.id === state.selectedRecipeId);
      if (recipe) renderDetailHeader(header, recipe);
    } else if (state.view === 'edit' && state.editDraft) {
      renderEditHeader(header);
    }
  }

  function render() {
    const header = document.getElementById('app-header');
    const main = document.getElementById('app-main');

    if (state.view === 'list') {
      renderListHeader(header);
      renderListView(main);
    } else if (state.view === 'detail') {
      const recipe = state.recipes.find((r) => r.id === state.selectedRecipeId);
      if (!recipe) {
        navigateToList();
        return;
      }
      renderDetailHeader(header, recipe);
      renderDetailView(main, recipe);
    } else if (state.view === 'edit') {
      renderEditHeader(header);
      renderEditView(main);
    }
  }

  // ------------------------------------------
  // 画面1：レシピ一覧
  // ------------------------------------------
  function renderSyncPill() {
    const cfg = BrewGistSync.getConfig();
    if (!cfg.token) return '';

    let dotClass = 'bg-emerald-400';
    let label = '同期済';
    if (state.syncStatus === 'syncing') {
      dotClass = 'bg-amber-400 animate-pulse';
      label = '同期中';
    } else if (state.syncStatus === 'error') {
      dotClass = 'bg-red-400';
      label = '同期エラー';
    } else if (state.syncStatus === 'pending' || cfg.pendingSync) {
      dotClass = 'bg-amber-400';
      label = '同期待ち';
    }

    return `
      <button onclick="handleSyncBadgeClick()" class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-espresso-700/90 hover:bg-espresso-700 text-[11px] font-bold text-espresso-100 transition" title="クラウド同期">
        <span class="w-2 h-2 rounded-full ${dotClass}"></span>
        <span>${label}</span>
      </button>
    `;
  }

  function handleSyncBadgeClick() {
    if (!state.isOnline || state.syncStatus === 'error') {
      openBackupModal();
      return;
    }
    triggerSync(false);
  }

  function renderListHeader(el) {
    el.innerHTML = `
      <div class="flex items-center gap-2.5">
        <div class="p-1.5 bg-amber-500/20 text-amber-400 rounded-lg">${icons.coffee}</div>
        <div>
          <h1 class="text-base font-bold tracking-wide leading-tight">BrewLab</h1>
          <p class="text-[11px] text-espresso-200 leading-tight">コーヒーレシピ開発ノート</p>
        </div>
      </div>
      <div class="flex items-center gap-1.5">
        ${!state.isOnline ? `
          <span class="px-2 py-1 rounded-full bg-stone-700 text-stone-200 text-[10px] font-bold border border-stone-600">
            オフライン
          </span>
        ` : ''}
        ${renderSyncPill()}
        <button onclick="openBackupModal()" class="p-2 rounded-lg text-espresso-200 hover:bg-espresso-700 active:bg-espresso-600 transition" aria-label="データ管理・クラウド同期">
          ${icons.settings}
        </button>
      </div>
    `;
  }

  function renderListView(el) {
    const filters = ['すべて', '浅煎り', '中煎り', '中深煎り', '深煎り'];
    const filtered = state.roastFilter === 'すべて'
      ? state.recipes
      : state.recipes.filter((r) => r.roastLevel === state.roastFilter);

    el.innerHTML = `
      <!-- 焙煎度フィルター -->
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-3 mb-2">
        ${filters.map((f) => `
          <button onclick="setRoastFilter('${f}')" class="shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition border ${
            state.roastFilter === f
              ? 'bg-espresso-800 text-white border-espresso-800 shadow-sm'
              : 'bg-white text-espresso-700 border-espresso-200 hover:bg-espresso-100'
          }">
            ${f}
          </button>
        `).join('')}
      </div>

      <!-- レシピカード一覧 -->
      <div class="space-y-3.5">
        ${filtered.length === 0 ? `
          <div class="text-center py-12 bg-white rounded-2xl border border-espresso-200/70">
            <p class="text-espresso-400 text-sm mb-3">該当するレシピがありません</p>
            <div class="flex flex-wrap items-center justify-center gap-2">
              <button onclick="openAIImportModal()" class="text-xs font-bold text-espresso-900 bg-amber-100 px-4 py-2 rounded-lg border border-amber-300">
                ✨ AIから取り込む
              </button>
              <button onclick="navigateToEdit()" class="text-xs font-bold text-amber-700 bg-amber-50 px-4 py-2 rounded-lg border border-amber-200">
                + 新しいレシピを作成
              </button>
            </div>
          </div>
        ` : filtered.map((r) => {
          const logCount = (r.logs || []).length;
          const latestLog = logCount > 0 ? r.logs[0] : null;
          return `
            <article onclick="navigateToDetail('${r.id}')" class="bg-white rounded-2xl p-4 shadow-sm border border-espresso-200/80 active:scale-[0.99] transition cursor-pointer">
              <div class="flex items-start justify-between gap-2 mb-2.5">
                <span class="inline-block px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${getRoastBadgeStyle(r.roastLevel)}">
                  ${escapeHtml(r.roastLevel)}
                </span>
                <span class="text-[11px] text-espresso-400 font-mono">更新 ${formatDate(r.updatedAt)}</span>
              </div>

              <h2 class="text-base font-bold text-espresso-900 mb-3 leading-snug">${escapeHtml(r.title)}</h2>

              <!-- パラメータ要約チップ -->
              <div class="grid grid-cols-4 gap-1.5 bg-espresso-50 rounded-xl p-2.5 border border-espresso-100 text-center">
                <div>
                  <div class="text-[10px] text-espresso-400">豆 / 湯</div>
                  <div class="text-xs font-bold font-mono text-espresso-800">${r.coffeeWeight}g/${r.totalWater}g</div>
                </div>
                <div>
                  <div class="text-[10px] text-espresso-400">湯温</div>
                  <div class="text-xs font-bold font-mono text-espresso-800">${r.waterTemp}℃</div>
                </div>
                <div>
                  <div class="text-[10px] text-espresso-400">挽き目</div>
                  <div class="text-xs font-bold font-mono text-espresso-800 truncate">${escapeHtml(r.grindSetting)}</div>
                </div>
                <div>
                  <div class="text-[10px] text-espresso-400">完了目標</div>
                  <div class="text-xs font-bold font-mono text-amber-700">${escapeHtml(r.targetFinishTime)}</div>
                </div>
              </div>

              <!-- ログ要約フッター -->
              <div class="mt-3 pt-2.5 border-t border-espresso-100 flex items-center justify-between text-[11px] text-espresso-500">
                <span>抽出ログ：<strong>${logCount}件</strong></span>
                <span class="truncate max-w-[60%]">
                  ${latestLog ? `最新: ${latestLog.date} (${escapeHtml(latestLog.comment.slice(0, 14))}...)` : 'タップしてタイムテーブルを見る →'}
                </span>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <!-- 新規作成 & AI取り込みFAB（片手操作用） -->
      <div class="fixed bottom-6 right-5 sm:right-[calc(50%-200px)] z-30 flex items-center gap-2">
        <button onclick="openAIImportModal()" class="bg-amber-500 hover:bg-amber-400 active:scale-95 text-espresso-900 px-3.5 py-3.5 rounded-full shadow-lg flex items-center gap-1.5 font-extrabold text-sm transition">
          ${icons.sparkle}
          <span>AI取り込み</span>
        </button>
        <button onclick="navigateToEdit()" class="bg-espresso-800 hover:bg-espresso-700 active:scale-95 text-white px-4 py-3.5 rounded-full shadow-lg flex items-center gap-2 font-bold text-sm transition">
          ${icons.plus}
          <span>新規レシピ</span>
        </button>
      </div>
    `;
  }

  function setRoastFilter(f) {
    state.roastFilter = f;
    render();
  }

  // ------------------------------------------
  // 画面2：レシピ詳細（直感的タイムテーブル特化）
  // ------------------------------------------
  function renderDetailHeader(el, recipe) {
    el.innerHTML = `
      <button onclick="navigateToList()" class="flex items-center gap-1 text-espresso-100 hover:text-white -ml-1.5 p-1.5 rounded-lg active:bg-espresso-700">
        ${icons.back}
        <span class="text-sm font-bold">一覧</span>
      </button>
      <div class="flex items-center gap-1">
        <button onclick="duplicateRecipe('${recipe.id}')" class="p-2 rounded-lg text-espresso-200 hover:bg-espresso-700 active:bg-espresso-600" title="レシピを複製">
          ${icons.duplicate}
        </button>
        <button onclick="navigateToEdit('${recipe.id}')" class="flex items-center gap-1 bg-espresso-700 hover:bg-espresso-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold">
          ${icons.edit}
          <span>編集</span>
        </button>
      </div>
    `;
  }

  function renderDetailView(el, recipe) {
    const ratio = formatRatio(recipe.coffeeWeight, recipe.totalWater);
    const maxWater = Number(recipe.totalWater) || Math.max(...recipe.steps.map((s) => Number(s.totalAmount) || 0), 1);

    el.innerHTML = `
      <!-- タイトル & 常時点灯トグル -->
      <div class="mb-4">
        <div class="flex items-center justify-between gap-2 mb-2">
          <span class="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold border ${getRoastBadgeStyle(recipe.roastLevel)}">
            ${escapeHtml(recipe.roastLevel)}
          </span>
          <button onclick="toggleWakeLock()" class="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition ${
            state.wakeLockActive
              ? 'bg-amber-500 text-espresso-900 border-amber-600 shadow-sm'
              : 'bg-white text-espresso-600 border-espresso-200'
          }">
            ${icons.sun}
            <span>${state.wakeLockActive ? '画面常時点灯 ON' : '抽出中の画面点灯'}</span>
          </button>
        </div>
        <h2 class="text-xl font-extrabold text-espresso-900 leading-snug">${escapeHtml(recipe.title)}</h2>
      </div>

      <!-- 基本パラメータカード（一目でわかるグリッド） -->
      <section class="bg-white rounded-2xl p-3.5 shadow-sm border border-espresso-200/80 mb-5">
        <div class="grid grid-cols-3 gap-2.5 text-center mb-2.5">
          <div class="bg-espresso-50 rounded-xl p-2.5 border border-espresso-100">
            <div class="text-[11px] text-espresso-500 font-medium">豆量</div>
            <div class="text-lg font-extrabold font-mono text-espresso-900">${recipe.coffeeWeight}<span class="text-xs font-normal ml-0.5">g</span></div>
          </div>
          <div class="bg-espresso-50 rounded-xl p-2.5 border border-espresso-100">
            <div class="text-[11px] text-espresso-500 font-medium">総湯量 (${ratio})</div>
            <div class="text-lg font-extrabold font-mono text-espresso-900">${recipe.totalWater}<span class="text-xs font-normal ml-0.5">g</span></div>
          </div>
          <div class="bg-amber-50 rounded-xl p-2.5 border border-amber-200/70">
            <div class="text-[11px] text-amber-800 font-medium">湯温</div>
            <div class="text-lg font-extrabold font-mono text-amber-900">${recipe.waterTemp}<span class="text-xs font-normal ml-0.5">℃</span></div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div class="bg-espresso-50 rounded-xl px-3 py-2 border border-espresso-100 flex flex-col justify-center">
            <div class="text-[10px] text-espresso-500">挽き目${recipe.grinder ? ` / ${escapeHtml(recipe.grinder)}` : ''}</div>
            <div class="text-base font-extrabold font-mono text-espresso-900">${escapeHtml(recipe.grindSetting)}</div>
          </div>
          <div class="bg-espresso-800 text-white rounded-xl px-3 py-2 flex flex-col justify-center">
            <div class="text-[10px] text-espresso-200">完了目標タイム</div>
            <div class="text-lg font-extrabold font-mono text-amber-400 leading-tight">
              ${escapeHtml(recipe.targetFinishTime)}
            </div>
          </div>
        </div>
      </section>

      <!-- 直感的タイムテーブル（メインエリア） -->
      <section class="mb-6">
        <div class="flex items-center justify-between mb-3 px-1">
          <h3 class="text-sm font-extrabold text-espresso-800 tracking-wide flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-amber-500"></span>
            注湯タイムテーブル
          </h3>
          <span class="text-[11px] text-espresso-400">スケールの数値と照合</span>
        </div>

        <div class="space-y-3">
          ${recipe.steps.map((step, idx) => {
            const isFinal = (step.pourAmount === 0 || (idx === recipe.steps.length - 1 && step.label.includes('完了')));
            const pct = Math.min(100, Math.round(((Number(step.totalAmount) || 0) / maxWater) * 100));

            return `
              <div class="timeline-item relative pl-9">
                <div class="timeline-line"></div>
                <!-- タイムラインのドット -->
                <div class="absolute left-0 top-3.5 w-8 h-8 rounded-full flex items-center justify-center font-mono text-xs font-extrabold z-10 shadow-sm ${
                  isFinal
                    ? 'bg-emerald-600 text-white ring-4 ring-emerald-50'
                    : 'bg-espresso-800 text-amber-400 ring-4 ring-espresso-50'
                }">
                  ${isFinal ? icons.check : idx + 1}
                </div>

                <!-- ステップカード -->
                <div class="rounded-2xl p-3.5 border transition ${
                  isFinal
                    ? 'bg-emerald-50/90 border-emerald-300 shadow-sm'
                    : 'bg-white border-espresso-200/90 shadow-sm'
                }">
                  <!-- 上段：時間帯 ＋ 目標累計湯量（最強調） -->
                  <div class="flex items-baseline justify-between gap-2 mb-1.5">
                    <div>
                      <span class="inline-block font-mono text-base font-extrabold tracking-tight ${
                        isFinal ? 'text-emerald-900' : 'text-espresso-900'
                      }">
                        ${escapeHtml(step.timeRange)}
                      </span>
                      <span class="ml-1.5 text-xs font-bold ${
                        isFinal ? 'text-emerald-700' : 'text-espresso-500'
                      }">
                        ${escapeHtml(step.label)}
                      </span>
                    </div>

                    <!-- 目標重量表示 -->
                    ${isFinal && step.pourAmount === 0 ? `
                      <div class="text-right shrink-0">
                        <span class="inline-block bg-emerald-600 text-white text-xs font-extrabold px-2.5 py-1 rounded-lg">
                          FINISH
                        </span>
                      </div>
                    ` : `
                      <div class="flex items-baseline gap-1.5 shrink-0">
                        ${step.pourAmount > 0 ? `
                          <span class="text-xs font-bold font-mono text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-md">
                            +${step.pourAmount}g
                          </span>
                        ` : ''}
                        <span class="font-mono text-2xl font-black text-espresso-900 leading-none">
                          ${step.totalAmount}<span class="text-xs font-bold text-espresso-500 ml-0.5">g</span>
                        </span>
                      </div>
                    `}
                  </div>

                  <!-- 進捗バー（視覚的な注湯量ゲージ） -->
                  ${!isFinal ? `
                    <div class="w-full h-1.5 bg-espresso-100 rounded-full overflow-hidden mb-2">
                      <div class="h-full bg-gradient-to-r from-amber-500 to-amber-600 rounded-full" style="width: ${pct}%"></div>
                    </div>
                  ` : ''}

                  <!-- 手順メモ -->
                  ${step.note ? `
                    <p class="text-xs leading-relaxed ${isFinal ? 'text-emerald-900 font-bold' : 'text-espresso-700'}">
                      ${escapeHtml(step.note)}
                    </p>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- レシピのポイント -->
      ${recipe.points && recipe.points.trim() ? `
        <section class="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 mb-6">
          <h3 class="text-xs font-extrabold text-amber-900 mb-1.5 uppercase tracking-wider">Point / 狙い</h3>
          <p class="text-sm text-espresso-800 leading-relaxed whitespace-pre-wrap">${escapeHtml(recipe.points)}</p>
        </section>
      ` : ''}

      <!-- AI相談アクションカード（Gemini連携） -->
      <section class="bg-gradient-to-br from-espresso-800 to-espresso-900 text-white rounded-2xl p-4 shadow-md mb-7">
        <div class="flex items-center justify-between mb-2">
          <div class="flex items-center gap-2">
            <span class="text-amber-400">${icons.sparkle}</span>
            <h3 class="text-sm font-bold">Geminiにレシピ改善を相談</h3>
          </div>
          <select onchange="changeCopyLogLimit(this.value)" class="bg-espresso-700 text-espresso-100 text-[11px] font-bold rounded-lg px-2 py-1 border border-espresso-600 outline-none">
            <option value="3" ${state.copyLogLimit === '3' ? 'selected' : ''}>ログ最新3件</option>
            <option value="all" ${state.copyLogLimit === 'all' ? 'selected' : ''}>ログ全件</option>
          </select>
        </div>
        <p class="text-xs text-espresso-200 mb-3 leading-relaxed">
          現在のレシピ条件・タイムテーブル・抽出ログを、Geminiへそのまま貼り付けて相談できるテキスト形式でコピーします。
        </p>
        <label class="flex items-center gap-2 text-[11px] text-espresso-100 mb-3 cursor-pointer">
          <input type="checkbox" ${state.includeJsonInPrompt ? 'checked' : ''} onchange="toggleIncludeJsonInPrompt(this.checked)" class="rounded text-amber-500" />
          <span>改善案にBrewLab取り込み用JSONの出力を含める</span>
        </label>
        <div class="space-y-2">
          <button onclick="copyForGemini('${recipe.id}')" class="w-full bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-espresso-900 font-extrabold py-3 px-4 rounded-xl shadow-sm flex items-center justify-center gap-2 text-sm transition">
            ${icons.copy}
            <span>相談用テキストをワンボタンコピー</span>
          </button>
          <button onclick="openAIImportModal('${recipe.id}')" class="w-full bg-espresso-700 hover:bg-espresso-600 active:scale-[0.98] text-espresso-100 font-bold py-2.5 px-4 rounded-xl border border-espresso-600 flex items-center justify-center gap-1.5 text-xs transition">
            ${icons.sparkle}
            <span>改善案のJSONを編集画面へ取り込む</span>
          </button>
        </div>
      </section>

      <!-- 抽出コメントログ -->
      <section class="mb-8">
        <div class="flex items-center justify-between mb-3 px-1">
          <h3 class="text-sm font-extrabold text-espresso-800 flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-espresso-600"></span>
            抽出コメントログ (${(recipe.logs || []).length})
          </h3>
          <button onclick="openLogModal('${recipe.id}')" class="bg-espresso-800 hover:bg-espresso-700 active:scale-95 text-white text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1 shadow-sm transition">
            ${icons.plus}
            <span>ログを追加</span>
          </button>
        </div>

        ${(recipe.logs || []).length === 0 ? `
          <div class="bg-white border border-dashed border-espresso-300 rounded-2xl p-6 text-center">
            <p class="text-xs text-espresso-500 mb-2">まだ抽出ログがありません。</p>
            <p class="text-[11px] text-espresso-400">ドリップ後の味や気づきを記録して、レシピを磨きましょう。</p>
          </div>
        ` : `
          <div class="space-y-3">
            ${recipe.logs.map((log) => `
              <div class="bg-white rounded-2xl p-4 border border-espresso-200/80 shadow-sm">
                <div class="flex items-center justify-between mb-2">
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-bold text-espresso-600">${escapeHtml(log.date)}</span>
                    ${log.actualTime ? `
                      <span class="font-mono text-[11px] font-bold bg-espresso-100 text-espresso-800 px-2 py-0.5 rounded-md">
                        実測 ${escapeHtml(log.actualTime)}
                      </span>
                    ` : ''}
                  </div>
                  <div class="flex items-center gap-1">
                    <button onclick="openLogModal('${recipe.id}', '${log.id}')" class="p-1.5 text-espresso-400 hover:text-espresso-700 rounded-lg">
                      ${icons.edit}
                    </button>
                    <button onclick="deleteLog('${recipe.id}', '${log.id}')" class="p-1.5 text-espresso-400 hover:text-red-600 rounded-lg">
                      ${icons.trash}
                    </button>
                  </div>
                </div>
                <p class="text-sm text-espresso-900 leading-relaxed whitespace-pre-wrap">${escapeHtml(log.comment)}</p>
              </div>
            `).join('')}
          </div>
        `}
      </section>

      <!-- レシピ削除リンク -->
      <div class="text-center pt-4 border-t border-espresso-200">
        <button onclick="deleteRecipe('${recipe.id}')" class="text-xs text-red-600 hover:text-red-700 font-medium inline-flex items-center gap-1 py-2 px-4">
          ${icons.trash}
          <span>このレシピを削除する</span>
        </button>
      </div>
    `;
  }

  function changeCopyLogLimit(val) {
    state.copyLogLimit = val;
  }

  // ------------------------------------------
  // 画面3：レシピ作成・編集画面
  // ------------------------------------------
  function renderEditHeader(el) {
    const isExisting = state.recipes.some((r) => r.id === state.editDraft.id);
    el.innerHTML = `
      <button onclick="${isExisting ? `navigateToDetail('${state.editDraft.id}')` : 'navigateToList()'}" class="text-sm text-espresso-200 hover:text-white font-medium px-1 py-1">
        キャンセル
      </button>
      <h1 class="text-sm font-bold">${isExisting ? 'レシピを編集' : '新規レシピ作成'}</h1>
      <button onclick="saveEditedRecipe()" class="bg-amber-500 hover:bg-amber-400 text-espresso-900 font-extrabold text-xs px-4 py-1.5 rounded-lg shadow-sm">
        保存
      </button>
    `;
  }

  function renderEditView(el) {
    const d = state.editDraft;
    const roastOptions = ['浅煎り', '中煎り', '中深煎り', '深煎り'];
    const isExisting = state.recipes.some((r) => r.id === d.id);

    el.innerHTML = `
      <form id="recipe-edit-form" onsubmit="event.preventDefault(); saveEditedRecipe();" class="space-y-5 pb-10">
        ${state.editDraftFromAI ? `
          <div class="bg-amber-50 border border-amber-300 text-espresso-900 rounded-2xl p-3.5 shadow-sm flex items-start gap-2.5">
            <span class="text-amber-600 shrink-0 mt-0.5">${icons.sparkle}</span>
            <div class="text-xs leading-relaxed">
              <p class="font-extrabold text-amber-900 mb-0.5">AIレシピを編集画面に読み込みました</p>
              <p class="text-espresso-700">内容を確認・微調整してから、右上の「保存」または下部の「この内容で保存する」を押してください。</p>
            </div>
          </div>
        ` : ''}

        <div class="flex justify-end">
          <button type="button" onclick="openAIImportModal('${isExisting ? d.id : ''}')" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold border border-amber-300 transition">
            ${icons.sparkle}
            <span>GeminiのJSONから${state.editDraftFromAI ? '再読み込み' : '流し込み'}</span>
          </button>
        </div>

        <!-- 基本情報 -->
        <section class="bg-white rounded-2xl p-4 border border-espresso-200 shadow-sm space-y-3.5">
          <h2 class="text-xs font-extrabold text-espresso-500 uppercase tracking-wider">基本パラメータ</h2>

          <div>
            <label class="block text-xs font-bold text-espresso-700 mb-1">レシピ名 *</label>
            <input type="text" required value="${escapeHtml(d.title)}" oninput="updateDraftField('title', this.value)"
              placeholder="例：浅煎りエチオピア 4投レシピ"
              class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-amber-500" />
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">焙煎度</label>
              <select onchange="updateDraftField('roastLevel', this.value)"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-amber-500">
                ${roastOptions.map((opt) => `<option value="${opt}" ${d.roastLevel === opt ? 'selected' : ''}>${opt}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">湯温 (℃)</label>
              <input type="number" step="1" value="${d.waterTemp}" oninput="updateDraftField('waterTemp', Number(this.value))"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-mono font-bold outline-none focus:border-amber-500" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">豆量 (g)</label>
              <input type="number" step="0.5" value="${d.coffeeWeight}" oninput="updateDraftField('coffeeWeight', Number(this.value))"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-mono font-bold outline-none focus:border-amber-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">総湯量 (g)</label>
              <input type="number" step="1" value="${d.totalWater}" oninput="updateDraftField('totalWater', Number(this.value))"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-mono font-bold outline-none focus:border-amber-500" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">挽き目</label>
              <input type="text" value="${escapeHtml(d.grindSetting)}" oninput="updateDraftField('grindSetting', this.value)"
                placeholder="例：19click"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-mono font-bold outline-none focus:border-amber-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">使用ミル</label>
              <input type="text" value="${escapeHtml(d.grinder)}" oninput="updateDraftField('grinder', this.value)"
                placeholder="例：TIMEMORE C3S"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-amber-500" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-espresso-700 mb-1">完了目標タイム（ドリッパーを外す目安）</label>
            <input type="text" value="${escapeHtml(d.targetFinishTime)}" oninput="updateDraftField('targetFinishTime', this.value)"
              placeholder="例：2:30"
              class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2.5 text-sm font-mono font-bold outline-none focus:border-amber-500" />
          </div>
        </section>

        <!-- タイムテーブル編集 -->
        <section class="bg-white rounded-2xl p-4 border border-espresso-200 shadow-sm space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-xs font-extrabold text-espresso-500 uppercase tracking-wider">タイムテーブル</h2>
            <button type="button" onclick="recalcStepTotals()" class="text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
              累計湯量を自動計算
            </button>
          </div>

          <div class="space-y-3">
            ${d.steps.map((s, idx) => `
              <div class="bg-espresso-50 rounded-xl p-3 border border-espresso-200/80 space-y-2.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-extrabold text-espresso-700">ステップ ${idx + 1}</span>
                  <button type="button" onclick="removeDraftStep(${idx})" class="text-xs text-red-500 hover:text-red-700 flex items-center gap-0.5 px-1.5 py-0.5">
                    ${icons.trash} 削除
                  </button>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block text-[10px] text-espresso-500 mb-0.5">時間帯</label>
                    <input type="text" value="${escapeHtml(s.timeRange)}" oninput="updateDraftStep(${idx}, 'timeRange', this.value)"
                      placeholder="0:00〜0:30"
                      class="w-full bg-white border border-espresso-200 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:border-amber-500" />
                  </div>
                  <div>
                    <label class="block text-[10px] text-espresso-500 mb-0.5">ステップ名</label>
                    <input type="text" value="${escapeHtml(s.label)}" oninput="updateDraftStep(${idx}, 'label', this.value)"
                      placeholder="1投目（蒸らし）"
                      class="w-full bg-white border border-espresso-200 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:border-amber-500" />
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block text-[10px] text-espresso-500 mb-0.5">今回の注湯量 (+g)</label>
                    <input type="number" value="${s.pourAmount}" oninput="updateDraftStep(${idx}, 'pourAmount', Number(this.value))"
                      class="w-full bg-white border border-espresso-200 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:border-amber-500" />
                  </div>
                  <div>
                    <label class="block text-[10px] text-espresso-500 mb-0.5">目標累計湯量 (g)</label>
                    <input type="number" value="${s.totalAmount}" oninput="updateDraftStep(${idx}, 'totalAmount', Number(this.value))"
                      class="w-full bg-white border border-espresso-200 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:border-amber-500" />
                  </div>
                </div>

                <div>
                  <label class="block text-[10px] text-espresso-500 mb-0.5">手順・注ぎ方メモ</label>
                  <input type="text" value="${escapeHtml(s.note)}" oninput="updateDraftStep(${idx}, 'note', this.value)"
                    placeholder="中心から外側へ「の」の字を描くように注ぐ"
                    class="w-full bg-white border border-espresso-200 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-amber-500" />
                </div>
              </div>
            `).join('')}
          </div>

          <button type="button" onclick="addDraftStep()" class="w-full py-2.5 rounded-xl border-2 border-dashed border-espresso-300 text-espresso-600 font-bold text-xs hover:bg-espresso-50 flex items-center justify-center gap-1">
            ${icons.plus} ステップを追加
          </button>
        </section>

        <!-- ポイント・メモ -->
        <section class="bg-white rounded-2xl p-4 border border-espresso-200 shadow-sm">
          <label class="block text-xs font-extrabold text-espresso-500 uppercase tracking-wider mb-2">レシピのポイント・狙い</label>
          <textarea rows="3" oninput="updateDraftField('points', this.value)"
            placeholder="このレシピで目指す味わいや注意点をメモ"
            class="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-3 text-sm outline-none focus:border-amber-500">${escapeHtml(d.points)}</textarea>
        </section>

        <button type="submit" class="w-full bg-espresso-800 hover:bg-espresso-700 text-white font-extrabold py-3.5 rounded-xl shadow-md text-sm">
          この内容で保存する
        </button>
      </form>
    `;
  }

  function updateDraftField(field, value) {
    if (!state.editDraft) return;
    state.editDraft[field] = value;
  }

  function updateDraftStep(idx, field, value) {
    if (!state.editDraft || !state.editDraft.steps[idx]) return;
    state.editDraft.steps[idx][field] = value;
  }

  function addDraftStep() {
    const steps = state.editDraft.steps;
    const lastTotal = steps.length > 0 ? (Number(steps[steps.length - 1].totalAmount) || 0) : 0;
    steps.push({
      id: 'step-' + Date.now(),
      timeRange: '',
      label: `${steps.length + 1}投目`,
      pourAmount: 0,
      totalAmount: lastTotal,
      note: ''
    });
    render();
  }

  function removeDraftStep(idx) {
    state.editDraft.steps.splice(idx, 1);
    render();
  }

  function recalcStepTotals() {
    let sum = 0;
    state.editDraft.steps.forEach((s) => {
      sum += (Number(s.pourAmount) || 0);
      s.totalAmount = sum;
    });
    if (sum > 0) {
      state.editDraft.totalWater = sum;
    }
    showToast('累計湯量を再計算しました');
    render();
  }

  async function saveEditedRecipe() {
    const d = state.editDraft;
    if (!d.title || !d.title.trim()) {
      showToast('レシピ名を入力してください');
      return;
    }
    d.title = d.title.trim();
    d.updatedAt = new Date().toISOString();

    const existingIdx = state.recipes.findIndex((r) => r.id === d.id);
    if (existingIdx >= 0) {
      state.recipes[existingIdx] = d;
      showToast('レシピを上書き保存しました');
    } else {
      state.recipes.unshift(d);
      showToast('新しいレシピを保存しました');
    }
    state.editDraftFromAI = false;
    await saveData();
    navigateToDetail(d.id);
  }

  // ==========================================
  // 7. モーダル：抽出コメントログ追加・編集
  // ==========================================
  function openLogModal(recipeId, logId = null) {
    const recipe = state.recipes.find((r) => r.id === recipeId);
    if (!recipe) return;
    const existingLog = logId ? (recipe.logs || []).find((l) => l.id === logId) : null;

    state.modalOpen = 'log';
    const root = document.getElementById('modal-root');
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-base font-extrabold text-espresso-900">${existingLog ? '抽出ログを編集' : '抽出ログを追加'}</h3>
          <button onclick="closeModal()" class="text-espresso-400 hover:text-espresso-700 text-sm font-bold px-2 py-1">閉じる</button>
        </div>
        <form onsubmit="event.preventDefault(); saveLog('${recipeId}', '${logId || ''}')" class="space-y-3.5">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">抽出日</label>
              <input id="log-date" type="date" required value="${existingLog ? escapeHtml(existingLog.date) : todayISO()}"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2 text-sm font-mono outline-none focus:border-amber-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-espresso-700 mb-1">実測完了タイム</label>
              <input id="log-time" type="text" value="${existingLog ? escapeHtml(existingLog.actualTime) : ''}"
                placeholder="例：${escapeHtml(recipe.targetFinishTime)}"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2 text-sm font-mono outline-none focus:border-amber-500" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-espresso-700 mb-1">味わいの感想・気づき *</label>
            <textarea id="log-comment" rows="4" required
              placeholder="例：甘みはしっかり出たが、後半に少し渋みを感じた。次回は湯温を1℃下げてみたい。"
              class="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-3 text-sm outline-none focus:border-amber-500">${existingLog ? escapeHtml(existingLog.comment) : ''}</textarea>
          </div>
          <button type="submit" class="w-full bg-espresso-800 hover:bg-espresso-700 text-white font-extrabold py-3 rounded-xl text-sm shadow-sm">
            ログを保存する
          </button>
        </form>
      </div>
    `;
  }

  async function saveLog(recipeId, logId) {
    const recipe = state.recipes.find((r) => r.id === recipeId);
    if (!recipe) return;
    const date = document.getElementById('log-date').value;
    const actualTime = document.getElementById('log-time').value.trim();
    const comment = document.getElementById('log-comment').value.trim();
    if (!comment) return;

    const now = new Date().toISOString();
    if (!recipe.logs) recipe.logs = [];
    if (logId) {
      const idx = recipe.logs.findIndex((l) => l.id === logId);
      if (idx >= 0) {
        recipe.logs[idx] = { ...recipe.logs[idx], date, actualTime, comment, updatedAt: now };
      }
      showToast('ログを更新しました');
    } else {
      recipe.logs.unshift({
        id: 'log-' + Date.now(),
        date,
        actualTime,
        comment,
        updatedAt: now
      });
      showToast('抽出ログを記録しました');
    }
    recipe.updatedAt = now;
    await saveData();
    closeModal();
    render();
  }

  async function deleteLog(recipeId, logId) {
    if (!confirm('この抽出ログを削除しますか？')) return;
    const recipe = state.recipes.find((r) => r.id === recipeId);
    if (!recipe) return;
    const now = new Date().toISOString();
    state.deletedLogIds[logId] = now;
    recipe.logs = (recipe.logs || []).filter((l) => l.id !== logId);
    recipe.updatedAt = now;
    await saveData();
    showToast('ログを削除しました');
    render();
  }

  // ==========================================
  // 8. モーダル：データ管理・クラウド同期・PWA
  // ==========================================
  async function openBackupModal() {
    state.modalOpen = 'backup';
    state.storageInfo = await BrewStorage.getStorageInfo();

    const cfg = BrewGistSync.getConfig();
    const totalLogs = state.recipes.reduce((sum, r) => sum + ((r.logs && r.logs.length) || 0), 0);
    const isConnected = Boolean(cfg.token);

    let statusBadge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-200 text-stone-700">未連携</span>';
    if (isConnected) {
      if (state.syncStatus === 'syncing') {
        statusBadge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">同期中...</span>';
      } else if (state.syncStatus === 'error') {
        statusBadge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">同期エラー</span>';
      } else {
        statusBadge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">連携済み</span>';
      }
    }

    const root = document.getElementById('modal-root');
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="bg-white w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4">
        <div class="flex items-center justify-between sticky top-0 bg-white pb-2 border-b border-espresso-100">
          <h3 class="text-base font-extrabold text-espresso-900">データ管理・クラウド同期</h3>
          <button onclick="closeModal()" class="text-espresso-400 hover:text-espresso-700 text-sm font-bold px-2 py-1">閉じる</button>
        </div>

        <!-- Section 1: 端末内データ永続化ステータス -->
        <section class="bg-espresso-50 rounded-2xl p-3.5 border border-espresso-200/80 space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-extrabold text-espresso-800">端末内データ永続化</h4>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${
              state.storageInfo.persisted
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }">
              ${state.storageInfo.persisted ? '保護済み (Persistent)' : '標準'}
            </span>
          </div>
          <div class="grid grid-cols-2 gap-2 text-[11px] text-espresso-700">
            <div>エンジン: <strong class="font-mono">${escapeHtml(state.storageInfo.engine)}</strong></div>
            <div>件数: <strong>${state.recipes.length}レシピ / ${totalLogs}ログ</strong></div>
          </div>
          <div class="text-[11px] text-espresso-500 font-mono">
            最終保存: ${formatDateTime(state.payloadUpdatedAt)}
          </div>
        </section>

        <!-- Section 2: Private GitHub Gist クラウド同期 -->
        <section class="bg-white rounded-2xl p-3.5 border border-espresso-200 space-y-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1.5">
              <span class="text-espresso-700">${icons.cloud}</span>
              <h4 class="text-xs font-extrabold text-espresso-900">Private GitHub Gist クラウド同期</h4>
            </div>
            ${statusBadge}
          </div>

          <p class="text-[11px] text-espresso-600 leading-relaxed">
            自分のGitHubアカウントの非公開（Secret）Gistにレシピを自動保存し、スマホ・PC間で双方向同期できます（完全無料）。
          </p>

          <details class="bg-espresso-50 rounded-xl p-2.5 border border-espresso-200/70 text-[11px] text-espresso-700">
            <summary class="font-bold cursor-pointer select-none">トークン取得手順（初回のみ・約1分）</summary>
            <ol class="list-decimal list-inside mt-2 space-y-1 leading-relaxed">
              <li>下のリンクからGitHubのトークン発行画面を開く</li>
              <li>Noteに「BrewLab Sync」、Expirationに任意の期限を設定</li>
              <li>Scopesは <strong>gist</strong> のみにチェックして生成</li>
              <li>発行された <code class="font-mono bg-white px-1 rounded">ghp_...</code> を下に貼り付けて保存</li>
            </ol>
            <a href="https://github.com/settings/tokens/new?scopes=gist&description=BrewLab%20Sync" target="_blank" rel="noopener"
              class="mt-2 inline-flex items-center gap-1 text-amber-800 font-bold underline">
              GitHubでgist用トークンを作成 ${icons.external}
            </a>
          </details>

          <div class="space-y-2.5">
            <div>
              <label class="block text-[11px] font-bold text-espresso-700 mb-1">GitHub Personal Access Token (gist権限)</label>
              <div class="flex gap-1.5">
                <input id="gist-token-input" type="password" value="${escapeHtml(cfg.token)}"
                  placeholder="ghp_xxxxxxxxxxxx"
                  class="flex-1 bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-amber-500" />
                <button type="button" onclick="toggleTokenVisibility()" class="px-2.5 py-2 bg-espresso-100 text-espresso-700 rounded-xl text-[11px] font-bold">
                  表示
                </button>
              </div>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-espresso-700 mb-1">Gist ID（空欄で自動作成/自動検出）</label>
              <input id="gist-id-input" type="text" value="${escapeHtml(cfg.gistId)}"
                placeholder="空欄でOK（2台目もトークンだけで自動検出）"
                class="w-full bg-espresso-50 border border-espresso-200 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-amber-500" />
            </div>

            <label class="flex items-center gap-2 text-xs text-espresso-800 cursor-pointer">
              <input id="gist-autosync-input" type="checkbox" ${cfg.autoSync ? 'checked' : ''} class="rounded text-amber-600" />
              <span>レシピやログの保存時に自動でクラウド同期する</span>
            </label>
          </div>

          ${cfg.lastSyncedAt ? `
            <div class="text-[11px] text-espresso-500 font-mono">
              最終同期: ${formatDateTime(cfg.lastSyncedAt)}${cfg.username ? ` (@${escapeHtml(cfg.username)})` : ''}
            </div>
          ` : ''}

          ${state.syncMessage ? `
            <div class="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-2">
              ${escapeHtml(state.syncMessage)}
            </div>
          ` : ''}

          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="saveAndTestGistSettings()" class="col-span-2 bg-espresso-800 hover:bg-espresso-700 text-white font-bold py-2.5 rounded-xl text-xs">
              設定を保存して接続テスト
            </button>
            ${isConnected ? `
              <button type="button" onclick="triggerSync(false)" class="col-span-2 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-extrabold py-2.5 rounded-xl text-xs">
                今すぐ同期（双方向マージ）
              </button>
              <button type="button" onclick="handleForcePush()" class="bg-espresso-100 hover:bg-espresso-200 text-espresso-800 font-bold py-2 rounded-xl text-[11px]">
                クラウドへ上書き
              </button>
              <button type="button" onclick="handleForcePull()" class="bg-espresso-100 hover:bg-espresso-200 text-espresso-800 font-bold py-2 rounded-xl text-[11px]">
                クラウドから復元
              </button>
              <button type="button" onclick="disconnectGist()" class="col-span-2 text-[11px] text-red-600 hover:text-red-700 font-bold py-1.5">
                クラウド連携を解除（ローカルデータは残ります）
              </button>
            ` : ''}
          </div>
        </section>

        <!-- Section 3: PWAインストール -->
        ${state.deferredInstallPrompt && !isStandaloneMode() ? `
          <section class="bg-amber-50 rounded-2xl p-3.5 border border-amber-200 space-y-2">
            <h4 class="text-xs font-extrabold text-amber-900">アプリとしてインストール (PWA)</h4>
            <p class="text-[11px] text-espresso-700">ホーム画面に追加すると、オフラインでもネイティブアプリのように全画面で素早く起動できます。</p>
            <button type="button" onclick="promptPwaInstall()" class="w-full bg-amber-500 hover:bg-amber-400 text-espresso-900 font-extrabold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5">
              ${icons.download}
              <span>ホーム画面に追加（アプリとしてインストール）</span>
            </button>
          </section>
        ` : ''}

        <!-- Section 4: JSONバックアップ / 復元 / リセット -->
        <section class="space-y-2.5 pt-2 border-t border-espresso-200">
          <h4 class="text-xs font-extrabold text-espresso-800">JSONファイルバックアップ</h4>
          <button onclick="exportJson()" class="w-full bg-espresso-800 hover:bg-espresso-700 text-white font-bold py-3 rounded-xl text-sm">
            JSONファイルに書き出す（バックアップ）
          </button>
          <label class="block w-full bg-espresso-100 hover:bg-espresso-200 text-espresso-800 font-bold py-3 rounded-xl text-sm text-center cursor-pointer">
            JSONファイルから読み込む（復元）
            <input type="file" accept=".json" onchange="importJson(event)" class="hidden" />
          </label>
          <div class="pt-2">
            <button onclick="resetToInitialData()" class="w-full text-xs text-red-600 hover:text-red-700 font-bold py-2">
              初期プリセット2レシピにリセットする
            </button>
          </div>
        </section>
      </div>
    `;
  }

  function toggleTokenVisibility() {
    const input = document.getElementById('gist-token-input');
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
  }

  async function saveAndTestGistSettings() {
    const tokenEl = document.getElementById('gist-token-input');
    const gistIdEl = document.getElementById('gist-id-input');
    const autoSyncEl = document.getElementById('gist-autosync-input');
    if (!tokenEl) return;

    const token = tokenEl.value.trim();
    const gistId = gistIdEl ? gistIdEl.value.trim() : '';
    const autoSync = autoSyncEl ? autoSyncEl.checked : true;

    if (!token) {
      showToast('GitHubトークンを入力してください');
      return;
    }

    try {
      showToast('GitHubに接続確認中...');
      const probe = await BrewGistSync.testAndDiscoverGist(token, gistId);
      BrewGistSync.saveConfig({
        token,
        gistId: probe.foundGistId || gistId,
        autoSync,
        username: probe.login
      });
      state.syncMessage = '';
      showToast(probe.message);
      await triggerSync(false);
    } catch (err) {
      state.syncStatus = 'error';
      state.syncMessage = err.message || '接続テストに失敗しました';
      showToast(state.syncMessage);
      openBackupModal();
    }
  }

  async function handleForcePush() {
    if (!confirm('現在の端末データでクラウド（Gist）を上書きしますか？')) return;
    try {
      state.syncStatus = 'syncing';
      renderHeaderOnly();
      await BrewGistSync.forcePush(buildCurrentPayload());
      state.syncStatus = 'synced';
      state.syncMessage = '';
      showToast('端末データでクラウドを上書きしました');
      render();
      openBackupModal();
    } catch (err) {
      state.syncStatus = 'error';
      state.syncMessage = err.message || '上書きに失敗しました';
      showToast(state.syncMessage);
      openBackupModal();
    }
  }

  async function handleForcePull() {
    if (!confirm('クラウド（Gist）のデータで現在の端末データを上書き復元しますか？')) return;
    try {
      state.syncStatus = 'syncing';
      renderHeaderOnly();
      const result = await BrewGistSync.forcePull();
      const normalized = BrewStorage.normalizePayload(result.payload);
      applyPayloadToState(normalized);
      await BrewStorage.savePayload(normalized, { preserveUpdatedAt: true, skipAutoSync: true });
      state.syncStatus = 'synced';
      state.syncMessage = '';
      showToast(`${normalized.recipes.length}件のレシピをクラウドから復元しました`);
      closeModal();
      navigateToList();
    } catch (err) {
      state.syncStatus = 'error';
      state.syncMessage = err.message || '復元に失敗しました';
      showToast(state.syncMessage);
      openBackupModal();
    }
  }

  function disconnectGist() {
    if (!confirm('クラウド同期の連携を解除しますか？（端末内のレシピデータは削除されません）')) return;
    BrewGistSync.disconnect();
    state.syncStatus = 'idle';
    state.syncMessage = '';
    showToast('クラウド連携を解除しました');
    render();
    openBackupModal();
  }

  async function promptPwaInstall() {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    if (outcome === 'accepted') {
      showToast('ホーム画面に追加しました！');
    }
    openBackupModal();
  }

  function exportJson() {
    const dataStr = BrewStorage.exportPayloadJson(buildCurrentPayload());
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brewlab_recipes_${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('バックアップファイルを書き出しました');
  }

  function importJson(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const parsed = BrewStorage.parseImportedJson(e.target.result);
        applyPayloadToState(parsed);
        await saveData();
        closeModal();
        navigateToList();
        showToast(`${parsed.recipes.length}件のレシピを復元しました`);
      } catch (err) {
        showToast('JSONファイルの読み込みに失敗しました');
      }
    };
    reader.readAsText(file);
  }

  async function resetToInitialData() {
    if (!confirm('現在のデータを破棄し、初期登録の2レシピに戻しますか？')) return;
    const now = new Date().toISOString();
    state.recipes.forEach((r) => {
      if (r && r.id) state.deletedIds[r.id] = now;
    });
    const fresh = JSON.parse(JSON.stringify(BrewStorage.INITIAL_RECIPES));
    fresh.forEach((r) => {
      r.updatedAt = now;
      delete state.deletedIds[r.id];
    });
    state.recipes = fresh;
    await saveData();
    closeModal();
    navigateToList();
    showToast('初期の2レシピにリセットしました');
  }

  function openAIImportModal(targetRecipeId = null) {
    state.modalOpen = 'ai-import';
    state.aiImportTargetRecipeId = targetRecipeId || null;
    const targetRecipe = state.aiImportTargetRecipeId
      ? state.recipes.find((r) => r.id === state.aiImportTargetRecipeId)
      : null;

    const root = document.getElementById('modal-root');
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="bg-white w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4">
        <div class="flex items-center justify-between sticky top-0 bg-white pb-2 border-b border-espresso-100">
          <div class="flex items-center gap-1.5">
            <span class="text-amber-600">${icons.sparkle}</span>
            <h3 class="text-base font-extrabold text-espresso-900">AIレシピを取り込む（確認後に保存）</h3>
          </div>
          <button onclick="closeModal()" class="text-espresso-400 hover:text-espresso-700 text-sm font-bold px-2 py-1">閉じる</button>
        </div>

        <p class="text-xs text-espresso-600 leading-relaxed">
          Geminiが出力した回答（前後の解説文ごとでOK）を貼り付けると、内容を編集画面に流し込みます。保存前に微調整できます。
        </p>

        ${targetRecipe ? `
          <div class="bg-espresso-50 rounded-xl p-3 border border-espresso-200 space-y-2">
            <div class="text-[11px] font-bold text-espresso-700">取り込み先の選択（「${escapeHtml(targetRecipe.title)}」）</div>
            <label class="flex items-center gap-2 text-xs text-espresso-800 cursor-pointer">
              <input type="radio" name="ai-import-mode" value="new" checked class="text-amber-600" />
              <span>新規レシピとして編集画面へ（元レシピを残す）</span>
            </label>
            <label class="flex items-center gap-2 text-xs text-espresso-800 cursor-pointer">
              <input type="radio" name="ai-import-mode" value="overwrite" class="text-amber-600" />
              <span>このレシピの上書き案として編集画面へ（ログは保持）</span>
            </label>
          </div>
        ` : ''}

        <button type="button" onclick="pasteAndImportAIRecipe()" class="w-full bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-espresso-900 font-extrabold py-3 px-4 rounded-xl shadow-sm flex items-center justify-center gap-2 text-sm transition">
          ${icons.copy}
          <span>クリップボードから貼り付けて編集画面へ</span>
        </button>

        <div class="space-y-2">
          <label for="ai-import-textarea" class="block text-[11px] font-bold text-espresso-700">または下に手動で貼り付け（JSON / Geminiの回答全文）</label>
          <textarea id="ai-import-textarea" rows="6"
            placeholder='{"title": "...", "steps": [...]} または Geminiの回答全文を貼り付け'
            class="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-3 text-xs font-mono outline-none focus:border-amber-500"></textarea>
          <div id="ai-import-error" class="hidden text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 leading-relaxed"></div>
          <button type="button" onclick="submitAIImportText()" class="w-full bg-espresso-800 hover:bg-espresso-700 text-white font-extrabold py-3 rounded-xl text-sm shadow-sm">
            解析して編集画面へ読み込む
          </button>
        </div>

        <details class="bg-espresso-50 rounded-2xl p-3.5 border border-espresso-200/80 space-y-2.5 text-xs text-espresso-700">
          <summary class="font-extrabold text-espresso-900 cursor-pointer select-none">Gemini Gem 設定用指示文 & フォーマットコピー</summary>
          <p class="text-[11px] text-espresso-600 leading-relaxed pt-1">
            Geminiの「Gem」に下の指示文を1度登録しておけば、次回から「浅煎りエチオピアのレシピ作って」と話しかけるだけで取り込み用JSONが出力されます。
          </p>
          <div class="space-y-2 pt-1">
            <button type="button" onclick="copyGeminiGemInstructions()" class="w-full bg-white hover:bg-espresso-100 text-espresso-900 font-bold py-2.5 px-3 rounded-xl border border-espresso-300 flex items-center justify-center gap-1.5 text-xs">
              ${icons.copy}
              <span>Gemini Gem 用指示文をコピー</span>
            </button>
            <button type="button" onclick="copyQuickRecipePrompt()" class="w-full bg-white hover:bg-espresso-100 text-espresso-800 font-bold py-2 px-3 rounded-xl border border-espresso-200 flex items-center justify-center gap-1.5 text-xs">
              ${icons.copy}
              <span>通常チャット用レシピ作成プロンプトをコピー</span>
            </button>
            <a href="https://gemini.google.com/gems/create" target="_blank" rel="noopener"
              class="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 underline pt-0.5">
              Gemini で新しい Gem を作成する ${icons.external}
            </a>
          </div>
        </details>
      </div>
    `;
  }

  function showAIImportError(msg) {
    const errEl = document.getElementById('ai-import-error');
    if (!errEl) {
      showToast(msg);
      return;
    }
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  }

  function applyParsedRecipeToEditDraft(rawText) {
    const modeEl = document.querySelector('input[name="ai-import-mode"]:checked');
    const isOverwrite = Boolean(state.aiImportTargetRecipeId && modeEl && modeEl.value === 'overwrite');
    const targetRecipe = isOverwrite
      ? state.recipes.find((r) => r.id === state.aiImportTargetRecipeId)
      : null;

    const draft = BrewAIImport.parseAIRecipeText(rawText, {
      targetRecipeId: targetRecipe ? targetRecipe.id : null,
      existingLogs: targetRecipe ? targetRecipe.logs : []
    });

    state.editDraft = draft;
    state.editDraftFromAI = true;
    state.view = 'edit';
    closeModal();
    window.scrollTo(0, 0);
    render();
    showToast('AIレシピを編集画面に読み込みました。確認後に保存してください');
  }

  async function pasteAndImportAIRecipe() {
    const ta = document.getElementById('ai-import-textarea');
    const errEl = document.getElementById('ai-import-error');
    if (errEl) errEl.classList.add('hidden');

    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      if (ta) ta.focus();
      showAIImportError('お使いのブラウザではクリップボード自動読み取りが制限されています。下の入力欄を長押しして貼り付けてください。');
      return;
    }

    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        if (ta) ta.focus();
        showAIImportError('クリップボードが空です。Geminiの回答をコピーしてからもう一度お試しください。');
        return;
      }
      if (ta) ta.value = clipText;
      applyParsedRecipeToEditDraft(clipText);
    } catch (err) {
      if (err && err.name && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        if (ta) ta.focus();
        showAIImportError('クリップボードの読み取りが許可されませんでした。下の入力欄を長押しして手動で貼り付けてください。');
      } else {
        showAIImportError((err && err.message) || '取り込みに失敗しました');
      }
    }
  }

  function submitAIImportText() {
    const ta = document.getElementById('ai-import-textarea');
    const errEl = document.getElementById('ai-import-error');
    if (errEl) errEl.classList.add('hidden');
    const rawText = ta ? ta.value : '';
    try {
      applyParsedRecipeToEditDraft(rawText);
    } catch (err) {
      showAIImportError((err && err.message) || 'JSONの解析に失敗しました');
    }
  }

  async function copyGeminiGemInstructions() {
    try {
      await writeClipboardText(BrewAIImport.GEMINI_GEM_INSTRUCTIONS);
      showToast(
        'Gemini Gem 用指示文をコピーしました！',
        `<a href="https://gemini.google.com/gems/create" target="_blank" rel="noopener" class="shrink-0 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1">Gem作成 ${icons.external}</a>`
      );
    } catch (_) {
      showToast('コピーに失敗しました');
    }
  }

  async function copyQuickRecipePrompt() {
    try {
      await writeClipboardText(BrewAIImport.QUICK_PROMPT_TEMPLATE);
      showToast(
        'レシピ作成プロンプトをコピーしました！',
        `<a href="https://gemini.google.com/" target="_blank" rel="noopener" class="shrink-0 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1">Geminiを開く ${icons.external}</a>`
      );
    } catch (_) {
      showToast('コピーに失敗しました');
    }
  }

  function closeModal() {
    state.modalOpen = null;
    state.aiImportTargetRecipeId = null;
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  document.getElementById('modal-root').addEventListener('click', (e) => {
    if (e.target.id === 'modal-root') closeModal();
  });

  // ==========================================
  // 9. PWA Service Worker & ネットワーク監視
  // ==========================================
  function applySwUpdate() {
    if (state.swWaitingWorker) {
      state.swWaitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');

      if (reg.waiting && navigator.serviceWorker.controller) {
        state.swWaitingWorker = reg.waiting;
        showToast(
          '新しいバージョンのアプリが利用可能です',
          `<button onclick="applySwUpdate()" class="shrink-0 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-bold px-3 py-1.5 rounded-lg text-xs">更新</button>`,
          0
        );
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            state.swWaitingWorker = newWorker;
            showToast(
              '新しいバージョンのアプリが利用可能です',
              `<button onclick="applySwUpdate()" class="shrink-0 bg-amber-500 hover:bg-amber-400 text-espresso-900 font-bold px-3 py-1.5 rounded-lg text-xs">更新</button>`,
              0
            );
          }
        });
      });

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    } catch (err) {
      console.warn('Service Worker registration failed:', err);
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (state.modalOpen === 'backup') {
      openBackupModal();
    }
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    showToast('BrewLabをホーム画面に追加しました！');
    if (state.modalOpen === 'backup') {
      openBackupModal();
    }
  });

  window.addEventListener('online', () => {
    state.isOnline = true;
    renderHeaderOnly();
    const cfg = BrewGistSync.getConfig();
    if (cfg.token && (cfg.pendingSync || cfg.autoSync)) {
      triggerSync(true);
    }
  });

  window.addEventListener('offline', () => {
    state.isOnline = false;
    renderHeaderOnly();
    showToast('オフラインモードになりました（端末内で利用可能です）');
  });

  // ==========================================
  // 10. 初期化 & グローバルハンドラ公開
  // ==========================================
  Object.assign(window, {
    navigateToList,
    navigateToDetail,
    navigateToEdit,
    duplicateRecipe,
    deleteRecipe,
    setRoastFilter,
    toggleWakeLock,
    changeCopyLogLimit,
    copyForGemini,
    toggleIncludeJsonInPrompt,
    openAIImportModal,
    pasteAndImportAIRecipe,
    submitAIImportText,
    copyGeminiGemInstructions,
    copyQuickRecipePrompt,
    updateDraftField,
    updateDraftStep,
    addDraftStep,
    removeDraftStep,
    recalcStepTotals,
    saveEditedRecipe,
    openLogModal,
    saveLog,
    deleteLog,
    openBackupModal,
    closeModal,
    exportJson,
    importJson,
    resetToInitialData,
    toggleTokenVisibility,
    saveAndTestGistSettings,
    triggerSync,
    handleForcePush,
    handleForcePull,
    disconnectGist,
    handleSyncBadgeClick,
    promptPwaInstall,
    applySwUpdate
  });

  async function initApp() {
    const payload = await BrewStorage.loadPayload();
    applyPayloadToState(payload);
    await BrewStorage.requestPersistentStorage();
    state.storageInfo = await BrewStorage.getStorageInfo();

    const cfg = BrewGistSync.getConfig();
    if (cfg.token) {
      state.syncStatus = cfg.pendingSync ? 'pending' : 'synced';
    }

    render();
    registerServiceWorker();

    if (cfg.token && cfg.autoSync && state.isOnline) {
      triggerSync(true);
    }
  }

  initApp();
})();
