(function (global) {
  'use strict';

  const CONFIG_KEY = 'brewlab_gist_config_v1';
  const GIST_FILENAME = 'brewlab_recipes.json';
  const GIST_DESCRIPTION = 'BrewLab Coffee Recipes Backup (Private)';

  function parseTs(iso) {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
  }

  function mergeTimestampMaps(a = {}, b = {}) {
    const out = {};
    const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    for (const key of keys) {
      const tsA = a && a[key] ? a[key] : '';
      const tsB = b && b[key] ? b[key] : '';
      out[key] = parseTs(tsA) >= parseTs(tsB) ? tsA : tsB;
    }
    return out;
  }

  function mergeLogs(localLogs = [], remoteLogs = [], deletedLogIds = {}) {
    const byId = new Map();

    const addLog = (log, sourcePriority) => {
      if (!log || !log.id) return;
      const delTs = parseTs(deletedLogIds[log.id]);
      const logTs = parseTs(log.updatedAt || log.date);
      if (deletedLogIds[log.id] && (!log.updatedAt || delTs >= logTs)) {
        return;
      }

      const existing = byId.get(log.id);
      if (!existing) {
        byId.set(log.id, { ...log, _priority: sourcePriority });
        return;
      }

      const existingTs = parseTs(existing.updatedAt);
      const nextTs = parseTs(log.updatedAt);
      if (nextTs > existingTs) {
        byId.set(log.id, { ...log, _priority: sourcePriority });
      } else if (nextTs === existingTs) {
        const existingLen = String(existing.comment || '').length;
        const nextLen = String(log.comment || '').length;
        if (nextLen > existingLen || (nextLen === existingLen && sourcePriority > existing._priority)) {
          byId.set(log.id, { ...log, _priority: sourcePriority });
        }
      }
    };

    (remoteLogs || []).forEach((l) => addLog(l, 1));
    (localLogs || []).forEach((l) => addLog(l, 2));

    const merged = Array.from(byId.values()).map(({ _priority, ...rest }) => rest);
    merged.sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
    return merged;
  }

  function mergePayloads(localPayload, remotePayload) {
    const local = localPayload || { recipes: [], deletedIds: {}, deletedLogIds: {} };
    const remote = remotePayload || { recipes: [], deletedIds: {}, deletedLogIds: {} };

    const deletedIds = mergeTimestampMaps(local.deletedIds, remote.deletedIds);
    const deletedLogIds = mergeTimestampMaps(local.deletedLogIds, remote.deletedLogIds);

    const localMap = new Map((local.recipes || []).map((r) => [r.id, r]));
    const remoteMap = new Map((remote.recipes || []).map((r) => [r.id, r]));

    const orderedIds = [];
    const seen = new Set();
    for (const r of (local.recipes || [])) {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        orderedIds.push(r.id);
      }
    }
    for (const r of (remote.recipes || [])) {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        orderedIds.push(r.id);
      }
    }

    const mergedRecipes = [];
    for (const id of orderedIds) {
      const localRecipe = localMap.get(id) || null;
      const remoteRecipe = remoteMap.get(id) || null;
      const maxRecipeTs = Math.max(
        parseTs(localRecipe && localRecipe.updatedAt),
        parseTs(remoteRecipe && remoteRecipe.updatedAt)
      );

      if (deletedIds[id] && parseTs(deletedIds[id]) >= maxRecipeTs) {
        continue;
      }

      if (localRecipe && !remoteRecipe) {
        mergedRecipes.push({
          ...JSON.parse(JSON.stringify(localRecipe)),
          logs: mergeLogs(localRecipe.logs, [], deletedLogIds)
        });
      } else if (!localRecipe && remoteRecipe) {
        mergedRecipes.push({
          ...JSON.parse(JSON.stringify(remoteRecipe)),
          logs: mergeLogs([], remoteRecipe.logs, deletedLogIds)
        });
      } else if (localRecipe && remoteRecipe) {
        const localTs = parseTs(localRecipe.updatedAt);
        const remoteTs = parseTs(remoteRecipe.updatedAt);
        const base = remoteTs > localTs ? remoteRecipe : localRecipe;
        mergedRecipes.push({
          ...JSON.parse(JSON.stringify(base)),
          logs: mergeLogs(localRecipe.logs, remoteRecipe.logs, deletedLogIds)
        });
      }
    }

    mergedRecipes.sort((a, b) => parseTs(b.updatedAt) - parseTs(a.updatedAt));

    return {
      version: '1.2',
      updatedAt: new Date().toISOString(),
      recipes: mergedRecipes,
      deletedIds,
      deletedLogIds
    };
  }

  function getConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          token: parsed.token || '',
          gistId: parsed.gistId || '',
          autoSync: parsed.autoSync !== false,
          lastSyncedAt: parsed.lastSyncedAt || null,
          pendingSync: Boolean(parsed.pendingSync),
          username: parsed.username || ''
        };
      }
    } catch (err) {
      console.warn('Failed to read Gist config:', err);
    }
    return {
      token: '',
      gistId: '',
      autoSync: true,
      lastSyncedAt: null,
      pendingSync: false,
      username: ''
    };
  }

  function saveConfig(partial) {
    const next = { ...getConfig(), ...partial };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    return next;
  }

  function disconnect() {
    localStorage.removeItem(CONFIG_KEY);
  }

  function buildHeaders(token) {
    return {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token.trim()}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
  }

  async function parseGitHubError(res) {
    let detail = '';
    try {
      const data = await res.json();
      detail = data && data.message ? data.message : '';
    } catch (_) {}
    if (res.status === 401) {
      return new Error('GitHubトークンが無効または期限切れです（401）');
    }
    if (res.status === 403) {
      return new Error(`GitHub APIへのアクセスが拒否されました（403${detail ? `: ${detail}` : ''}）`);
    }
    if (res.status === 404) {
      return new Error('指定されたGistが見つかりません（404）');
    }
    return new Error(`GitHub APIエラー (${res.status}${detail ? `: ${detail}` : ''})`);
  }

  async function testAndDiscoverGist(token, existingGistId = '') {
    const cleanToken = (token || '').trim();
    const cleanGistId = (existingGistId || '').trim();
    if (!cleanToken) {
      throw new Error('GitHub Personal Access Tokenを入力してください');
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: buildHeaders(cleanToken)
    });
    if (!userRes.ok) {
      throw await parseGitHubError(userRes);
    }
    const userData = await userRes.json();
    const login = userData.login || '';

    if (cleanGistId) {
      const gistRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(cleanGistId)}`, {
        headers: buildHeaders(cleanToken)
      });
      if (!gistRes.ok) {
        throw await parseGitHubError(gistRes);
      }
      const gistData = await gistRes.json();
      return {
        ok: true,
        login,
        foundGistId: gistData.id,
        message: `@${login} で接続確認・Gistを検出しました`
      };
    }

    const listRes = await fetch('https://api.github.com/gists?per_page=100', {
      headers: buildHeaders(cleanToken)
    });
    if (!listRes.ok) {
      throw await parseGitHubError(listRes);
    }
    const gists = await listRes.json();
    const matched = Array.isArray(gists)
      ? gists.find((g) => g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME))
      : null;

    return {
      ok: true,
      login,
      foundGistId: matched ? matched.id : '',
      message: matched
        ? `@${login} で既存のBrewLab Gistを自動検出しました`
        : `@${login} で認証成功（初回同期時にPrivate Gistを自動作成します）`
    };
  }

  function serializeForGist(payload) {
    return JSON.stringify({
      version: '1.2',
      updatedAt: payload.updatedAt || new Date().toISOString(),
      recipes: payload.recipes || [],
      deletedIds: payload.deletedIds || {},
      deletedLogIds: payload.deletedLogIds || {}
    }, null, 2);
  }

  async function createGist(token, payload) {
    const res = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: serializeForGist(payload)
          }
        }
      })
    });
    if (!res.ok) {
      throw await parseGitHubError(res);
    }
    const data = await res.json();
    return data.id;
  }

  async function fetchGistPayload(token, gistId) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers: buildHeaders(token)
    });
    if (!res.ok) {
      throw await parseGitHubError(res);
    }
    const data = await res.json();
    const file = data.files && data.files[GIST_FILENAME];
    if (!file) {
      return null;
    }

    let rawContent = file.content;
    if (file.truncated && file.raw_url) {
      const rawRes = await fetch(file.raw_url);
      if (!rawRes.ok) {
        throw new Error('Gistデータの取得に失敗しました');
      }
      rawContent = await rawRes.text();
    }

    const parsed = JSON.parse(rawContent);
    if (!parsed || !Array.isArray(parsed.recipes)) {
      throw new Error('Gist内のJSON形式が不正です');
    }
    return parsed;
  }

  async function pushGistPayload(token, gistId, payload) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers: buildHeaders(token),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        files: {
          [GIST_FILENAME]: {
            content: serializeForGist(payload)
          }
        }
      })
    });
    if (!res.ok) {
      throw await parseGitHubError(res);
    }
    return res.json();
  }

  async function syncNow(localPayload) {
    const cfg = getConfig();
    if (!cfg.token) {
      throw new Error('GitHubトークンが設定されていません');
    }

    let gistId = cfg.gistId;
    let username = cfg.username;

    if (!gistId) {
      const probe = await testAndDiscoverGist(cfg.token, '');
      username = probe.login || username;
      if (probe.foundGistId) {
        gistId = probe.foundGistId;
      } else {
        gistId = await createGist(cfg.token, localPayload);
        const now = new Date().toISOString();
        saveConfig({ gistId, username, lastSyncedAt: now, pendingSync: false });
        return { payload: localPayload, action: 'created', gistId };
      }
    }

    const remotePayload = await fetchGistPayload(cfg.token, gistId);
    const merged = remotePayload ? mergePayloads(localPayload, remotePayload) : localPayload;
    await pushGistPayload(cfg.token, gistId, merged);
    const now = new Date().toISOString();
    saveConfig({ gistId, username, lastSyncedAt: now, pendingSync: false });
    return { payload: merged, action: 'merged', gistId };
  }

  async function forcePush(localPayload) {
    const cfg = getConfig();
    if (!cfg.token) {
      throw new Error('GitHubトークンが設定されていません');
    }
    let gistId = cfg.gistId;
    if (!gistId) {
      gistId = await createGist(cfg.token, localPayload);
    } else {
      await pushGistPayload(cfg.token, gistId, localPayload);
    }
    const now = new Date().toISOString();
    saveConfig({ gistId, lastSyncedAt: now, pendingSync: false });
    return { payload: localPayload, gistId };
  }

  async function forcePull() {
    const cfg = getConfig();
    if (!cfg.token) {
      throw new Error('GitHubトークンが設定されていません');
    }
    let gistId = cfg.gistId;
    if (!gistId) {
      const probe = await testAndDiscoverGist(cfg.token, '');
      if (!probe.foundGistId) {
        throw new Error('クラウド上にBrewLabのGistが見つかりません');
      }
      gistId = probe.foundGistId;
    }
    const remotePayload = await fetchGistPayload(cfg.token, gistId);
    if (!remotePayload) {
      throw new Error('Gist内にレシピデータが見つかりません');
    }
    const now = new Date().toISOString();
    saveConfig({ gistId, lastSyncedAt: now, pendingSync: false });
    return { payload: remotePayload, gistId };
  }

  const api = {
    CONFIG_KEY,
    GIST_FILENAME,
    mergePayloads,
    getConfig,
    saveConfig,
    disconnect,
    testAndDiscoverGist,
    createGist,
    fetchGistPayload,
    pushGistPayload,
    syncNow,
    forcePush,
    forcePull
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.BrewGistSync = api;
})(typeof window !== 'undefined' ? window : globalThis);
