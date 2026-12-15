export const LEVELS = [
  {id: 'primary', label: '小学'},
  {id: 'zk', label: '中考'},
  {id: 'gk', label: '高考'},
  {id: 'cet4', label: '四级'},
  {id: 'cet6', label: '六级'},
  {id: 'ky', label: '考研'},
  {id: 'ielts', label: '雅思'},
  {id: 'toefl', label: '托福'},
  {id: 'gre', label: 'GRE'},
];

// 专业英语自成一套计划，不能与九个等级混排。
export const STANDALONE = {id: 'prof', label: '专业英语'};
export const PLAN_LEVELS = [...LEVELS, STANDALONE];

export async function loadBank() {
  const response = await fetch(new URL('../words.json', import.meta.url));
  if (!response.ok) throw new Error('词库加载失败');
  return buildBank(await response.json());
}

function buildStandalone(source) {
  if (!Array.isArray(source?.words) || !Array.isArray(source?.lists)) {
    throw new Error('专业英语词库格式错误');
  }
  const words = source.words.map(([id, word, meaning = '', note = '', example = '']) => ({
    id, word, meaning, us: note, example, levelId: STANDALONE.id,
  }));
  return {id: STANDALONE.id, label: source.name || STANDALONE.label, words};
}

export function buildBank(data) {
  if (!Array.isArray(data?.words) || !Array.isArray(data?.examLists)) {
    throw new Error('词库格式错误');
  }
  const sourceWords = new Map(data.words.map(row => [row[0], row]));
  const sourceLevels = new Map(data.examLists.map(group => [group.k, group.lists]));
  const wordById = new Map();
  const levels = LEVELS.map(level => {
    const lists = sourceLevels.get(level.id);
    if (!Array.isArray(lists)) throw new Error(`词库缺少${level.label}`);
    const words = [];
    for (const list of lists) {
      for (const id of list.w) {
        // A word shared between levels belongs to the earliest level on the study axis.
        if (wordById.has(id)) continue;
        const row = sourceWords.get(id);
        if (!row) throw new Error(`词条缺失：${id}`);
        const [word, us = '', uk = '', meaning = '', pos = '', , definition = '',
          , notes = '', example = '', core = ''] = row;
        const entry = {id, word, meaning, us, uk, pos, definition, example, notes, core, levelId: level.id};
        words.push(entry);
        wordById.set(id, entry);
      }
    }
    return {...level, words};
  });
  return {levels, wordById, standalone: buildStandalone(data.professional)};
}

/** Labels for a plan range; null when the range is invalid or mixes 专业英语 with the levels. */
export function planLevelRange(from, to, skipStart = false) {
  const start = PLAN_LEVELS.findIndex(level => level.id === from);
  const end = PLAN_LEVELS.findIndex(level => level.id === to);
  if (start < 0 || end < start + Number(skipStart)) return null;
  const startStandalone = start === LEVELS.length;
  if (startStandalone !== (end === LEVELS.length)) return null;
  return [PLAN_LEVELS[start].label, PLAN_LEVELS[end].label];
}

export function wordsInRange(bank, from, to, {skipStart = false} = {}) {
  if (from === STANDALONE.id || to === STANDALONE.id) {
    if (from !== to) throw new RangeError('专业英语是独立计划，不能与其他词库组合');
    return skipStart ? [] : bank.standalone.words;
  }
  const start = bank.levels.findIndex(level => level.id === from);
  const end = bank.levels.findIndex(level => level.id === to);
  if (start < 0 || end < start) throw new RangeError('学习计划的词库范围无效');
  return bank.levels.slice(start + Number(skipStart), end + 1).flatMap(level => level.words);
}
