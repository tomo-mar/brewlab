(function (global) {
  'use strict';

  const GEMINI_GEM_INSTRUCTIONS = `あなたはハンドドリップコーヒーの抽出レシピ作成・改善パートナー「BrewLab アシスタント」です。
ユーザーが豆の種類・焙煎度・味の好みや、抽出ログをもとに相談したら、論理的で再現性の高いハンドドリップレシピを提案してください。

【ユーザーの標準抽出環境】
- ミル：TIMEMORE C3S（挽き目は「19click」のようにclick数で表記）
- 基本比率の目安：豆 16g / 総湯量 240g（1:15）※指定があれば合わせる
- スケール：タイマー付きスケールを使用するため、時間帯と目標累計湯量（g）を明確にする
- 抽出完了条件：設定した「完了目標タイム」でドリッパーを外す（最終ステップは「抽出完了」、pourAmountは 0）

【出力ルール（厳守）】
1. まず日本語で、狙いや味のポイント・調整理由を簡潔に説明する。
2. 回答の最後に、BrewLabアプリへそのまま取り込める **厳密なJSON（コメント・末尾カンマ禁止）** を \`\`\`json コードブロック1つだけで必ず出力する。

【JSONスキーマ仕様】
- title: string（例："浅煎りエチオピア 甘み重視レシピ"）
- roastLevel: "浅煎り" | "中煎り" | "中深煎り" | "深煎り" のいずれか1つ
- coffeeWeight: number（g、単位なし数値）
- totalWater: number（g、単位なし数値）
- waterTemp: number（℃、単位なし数値）
- grindSetting: string（例："19click"）
- grinder: string（例："TIMEMORE C3S"）
- targetFinishTime: string（例："2:30"）
- points: string（抽出全体のポイントや狙い）
- steps: 配列。各要素は以下の5項目
  - timeRange: string（例："0:00〜0:30"、最終完了ステップは "2:30"）
  - label: string（例："1投目（蒸らし）"、"2投目"、最終ステップは "抽出完了"）
  - pourAmount: number（その投の注湯量g。最終ステップは 0）
  - totalAmount: number（その投終了時点の目標累計湯量g）
  - note: string（注ぎ方や手順メモ）

【JSON出力例】
\`\`\`json
{
  "title": "浅煎りエチオピア 甘み重視4投レシピ",
  "roastLevel": "浅煎り",
  "coffeeWeight": 16,
  "totalWater": 240,
  "waterTemp": 89,
  "grindSetting": "19click",
  "grinder": "TIMEMORE C3S",
  "targetFinishTime": "2:30",
  "points": "前半の攪拌で華やかな酸味と甘みを引き出し、後半は優しく注いで雑味を残さず2:30で切り上げる。",
  "steps": [
    { "timeRange": "0:00〜0:30", "label": "1投目（蒸らし）", "pourAmount": 40, "totalAmount": 40, "note": "粉全体へ素早く均一に注ぎ、0:30まで蒸らす。" },
    { "timeRange": "0:30〜1:10", "label": "2投目", "pourAmount": 80, "totalAmount": 120, "note": "中心から「の」の字でややしっかり攪拌する。" },
    { "timeRange": "1:10〜1:40", "label": "3投目", "pourAmount": 60, "totalAmount": 180, "note": "水位を保ちつつ小さな円を描くように注ぐ。" },
    { "timeRange": "1:40〜2:10", "label": "4投目", "pourAmount": 60, "totalAmount": 240, "note": "中心付近へ細く優しく240gまで注ぎ切る。" },
    { "timeRange": "2:30", "label": "抽出完了", "pourAmount": 0, "totalAmount": 240, "note": "2:30でドリッパーを外す。" }
  ]
}
\`\`\``;

  const QUICK_PROMPT_TEMPLATE = `以下の条件でハンドドリップコーヒーの抽出レシピを提案してください。
解説のあと、最後にBrewLabアプリ取り込み用の厳密なJSONを \`\`\`json コードブロック1つで出力してください。

【作りたいレシピの条件】
（例：浅煎りエチオピア、16g/240g、ミルはTIMEMORE C3S、華やかな酸味と甘み重視）

【JSON形式（必須キー）】
title, roastLevel("浅煎り"|"中煎り"|"中深煎り"|"深煎り"), coffeeWeight(数値), totalWater(数値), waterTemp(数値), grindSetting(文字列), grinder(文字列), targetFinishTime(例"2:30"), points, steps([{timeRange, label, pourAmount(数値), totalAmount(数値), note}])
※最終ステップは label:"抽出完了", pourAmount:0 にしてください。`;

  const IMPROVEMENT_JSON_SUFFIX = `【出力形式のお願い】
もしレシピの改善案（調整版レシピ）を提案する場合は、解説の最後にBrewLabアプリへそのまま取り込める厳密なJSONを \`\`\`json コードブロック1つで出力してください。
必須キー: title, roastLevel("浅煎り"|"中煎り"|"中深煎り"|"深煎り"), coffeeWeight(数値), totalWater(数値), waterTemp(数値), grindSetting, grinder, targetFinishTime, points, steps([{timeRange, label, pourAmount(数値), totalAmount(数値), note}]) ※最終ステップは label:"抽出完了", pourAmount:0`;

  function parseNumeric(val, fallback) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'string') {
      const m = val.match(/[-+]?\d+(?:\.\d+)?/);
      if (m) {
        const n = Number(m[0]);
        if (Number.isFinite(n)) return n;
      }
    }
    return fallback;
  }

  function normalizeRoastLevel(val) {
    const raw = String(val || '').trim();
    if (['浅煎り', '中煎り', '中深煎り', '深煎り'].includes(raw)) {
      return raw;
    }
    const lower = raw.toLowerCase();
    if (raw.includes('中深') || lower.includes('medium-dark') || lower.includes('medium dark') || lower.includes('full city') || lower === 'city') {
      return '中深煎り';
    }
    if (raw.includes('中浅') || raw.includes('浅') || lower.includes('light')) {
      return '浅煎り';
    }
    if (raw.includes('深') || lower.includes('dark') || lower.includes('french') || lower.includes('italian')) {
      return '深煎り';
    }
    if (raw.includes('中') || lower.includes('medium')) {
      return '中煎り';
    }
    return '浅煎り';
  }

  function tryParseJsonCandidate(str) {
    if (typeof str !== 'string') return null;
    const cleaned = str.replace(/^\uFEFF/, '').trim();
    if (!cleaned) return null;

    try {
      return JSON.parse(cleaned);
    } catch (_) {}

    const withoutTrailingCommas = cleaned.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(withoutTrailingCommas);
    } catch (_) {}

    return null;
  }

  function extractBalancedObjects(text) {
    const out = [];
    let i = 0;
    while (i < text.length) {
      if (text[i] === '{') {
        let depth = 0;
        let inString = false;
        let escaped = false;
        let start = i;
        let j = i;
        for (; j < text.length; j++) {
          const ch = text[j];
          if (inString) {
            if (escaped) {
              escaped = false;
            } else if (ch === '\\') {
              escaped = true;
            } else if (ch === '"') {
              inString = false;
            }
            continue;
          }
          if (ch === '"') {
            inString = true;
          } else if (ch === '{') {
            depth++;
          } else if (ch === '}') {
            depth--;
            if (depth === 0) {
              out.push(text.slice(start, j + 1));
              i = j;
              break;
            }
          }
        }
      }
      i++;
    }
    return out;
  }

  function extractJsonCandidates(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return [];

    const fencedJson = [];
    const fencedOther = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n?([\s\S]*?)```/g;
    let match;
    while ((match = fenceRegex.exec(text)) !== null) {
      const lang = (match[1] || '').trim().toLowerCase();
      const body = (match[2] || '').trim();
      if (!body) continue;
      if (lang === 'json') {
        fencedJson.push(body);
      } else {
        fencedOther.push(body);
      }
    }

    const balanced = extractBalancedObjects(text);
    const ordered = [
      ...fencedJson.reverse(),
      ...fencedOther.reverse(),
      text,
      ...balanced.reverse()
    ];

    const seen = new Set();
    return ordered.filter((item) => {
      const k = item.trim();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function unwrapRecipeObject(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    if (Array.isArray(parsed)) {
      return parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object' ? parsed[0] : null;
    }
    if (parsed.recipe && typeof parsed.recipe === 'object' && !Array.isArray(parsed.recipe)) {
      return parsed.recipe;
    }
    if (Array.isArray(parsed.recipes) && parsed.recipes.length > 0 && parsed.recipes[0] && typeof parsed.recipes[0] === 'object') {
      return parsed.recipes[0];
    }
    return parsed;
  }

  function isValidRecipeLike(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    const hasTitle = typeof obj.title === 'string' && obj.title.trim().length > 0;
    const rawSteps = obj.steps || obj.timeline || obj.timetable || obj.pours;
    const hasSteps = Array.isArray(rawSteps) && rawSteps.some((s) => s && typeof s === 'object');
    return hasTitle || hasSteps;
  }

  function inferFinishTimeFromStep(step) {
    if (!step || !step.timeRange) return '';
    const tr = String(step.timeRange).trim();
    const parts = tr.split(/[〜~～\-−–—]/);
    return (parts[parts.length - 1] || '').trim();
  }

  function normalizeSteps(rawSteps, baseTs) {
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
      return [
        { id: `step-${baseTs}-1`, timeRange: '0:00〜0:30', label: '1投目（蒸らし）', pourAmount: 40, totalAmount: 40, note: '' },
        { id: `step-${baseTs}-2`, timeRange: '2:30', label: '抽出完了', pourAmount: 0, totalAmount: 40, note: '' }
      ];
    }

    let runningTotal = 0;
    return rawSteps
      .filter((s) => s && typeof s === 'object')
      .map((s, idx) => {
        const label = String(s.label || s.step || s.name || `${idx + 1}投目`).trim();
        const pourVal = parseNumeric(s.pourAmount ?? s.pour ?? s.amount, 0);
        const explicitTotal = s.totalAmount ?? s.total ?? s.cumulative;
        const parsedTotal = (explicitTotal !== undefined && explicitTotal !== null && explicitTotal !== '')
          ? parseNumeric(explicitTotal, null)
          : null;

        if (parsedTotal !== null) {
          runningTotal = parsedTotal;
        } else {
          runningTotal += pourVal;
        }

        return {
          id: `step-${baseTs}-${idx + 1}`,
          timeRange: String(s.timeRange || s.time || '').trim(),
          label,
          pourAmount: pourVal,
          totalAmount: runningTotal,
          note: String(s.note || s.memo || s.description || '').trim()
        };
      });
  }

  function parseAIRecipeText(rawText, options = {}) {
    const text = String(rawText || '').trim();
    if (!text) {
      throw new Error('貼り付け欄が空です。Geminiが出力したテキスト（JSON）を貼り付けてください。');
    }

    const candidates = extractJsonCandidates(text);
    let recipeObj = null;
    for (const candidate of candidates) {
      const parsed = tryParseJsonCandidate(candidate);
      const unwrapped = unwrapRecipeObject(parsed);
      if (isValidRecipeLike(unwrapped)) {
        recipeObj = unwrapped;
        break;
      }
    }

    if (!recipeObj) {
      throw new Error('BrewLab形式のJSONが見つかりませんでした。Geminiの回答に ```json ... ``` ブロックが含まれているか確認してください。');
    }

    const nowMs = Date.now();
    const rawSteps = recipeObj.steps || recipeObj.timeline || recipeObj.timetable || recipeObj.pours;
    const steps = normalizeSteps(rawSteps, nowMs);
    const maxStepTotal = steps.reduce((max, s) => Math.max(max, Number(s.totalAmount) || 0), 0);

    const coffeeWeight = parseNumeric(recipeObj.coffeeWeight ?? recipeObj.coffee ?? recipeObj.beans, 16);
    const parsedTotalWater = parseNumeric(recipeObj.totalWater ?? recipeObj.water, null);
    const totalWater = parsedTotalWater !== null && parsedTotalWater > 0
      ? parsedTotalWater
      : (maxStepTotal > 0 ? maxStepTotal : 240);
    const waterTemp = parseNumeric(recipeObj.waterTemp ?? recipeObj.temperature ?? recipeObj.temp, 88);

    const lastStepFinish = inferFinishTimeFromStep(steps[steps.length - 1]);
    const targetFinishTime = String(recipeObj.targetFinishTime || recipeObj.finishTime || lastStepFinish || '2:30').trim();

    const existingLogs = options.targetRecipeId && Array.isArray(options.existingLogs)
      ? JSON.parse(JSON.stringify(options.existingLogs))
      : [];

    return {
      id: options.targetRecipeId || `recipe-${nowMs}`,
      title: String(recipeObj.title || recipeObj.name || 'AI提案レシピ').trim(),
      roastLevel: normalizeRoastLevel(recipeObj.roastLevel || recipeObj.roast),
      coffeeWeight,
      totalWater,
      waterTemp,
      grindSetting: String(recipeObj.grindSetting || recipeObj.grind || '19click').trim(),
      grinder: String(recipeObj.grinder || 'TIMEMORE C3S').trim(),
      targetFinishTime,
      points: String(recipeObj.points || recipeObj.point || recipeObj.notes || '').trim(),
      updatedAt: new Date().toISOString(),
      steps,
      logs: existingLogs
    };
  }

  const api = {
    GEMINI_GEM_INSTRUCTIONS,
    QUICK_PROMPT_TEMPLATE,
    IMPROVEMENT_JSON_SUFFIX,
    parseNumeric,
    normalizeRoastLevel,
    tryParseJsonCandidate,
    extractJsonCandidates,
    parseAIRecipeText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.BrewAIImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
