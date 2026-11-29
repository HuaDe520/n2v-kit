/**
 * features.mjs —— n2v-kit 的统一开关（唯一配置）
 *
 * 文件：D:/dsh/n2v-kit/config/features.json
 * 用途：ask-gate / cost-gate / confirm-panel / 侧栏入口 的运行时开关。
 * 门控每次调用读一次（文件很小），改开关不必重启 DSH；侧栏入口的显示需刷新页面。
 */
import fs from 'node:fs';
import path from 'node:path';

export const FEATURES_FILE = process.env.N2V_FEATURES_FILE || 'D:/dsh/n2v-kit/config/features.json';

export const DEFAULTS = {
  askGate: true,
  costGate: true,
  confirmPanel: true,
  confirmPanelClient: true,
  toolManager: true,
  skillPalace: true,
};

export function readFeatures() {
  try {
    const j = JSON.parse(fs.readFileSync(FEATURES_FILE, 'utf8'));
    return { ...DEFAULTS, ...(j && typeof j === 'object' ? j : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function featureEnabled(name) {
  return readFeatures()[name] !== false;
}

export function writeFeatures(patch) {
  const cur = readFeatures();
  const next = { ...cur };
  for (const [k, v] of Object.entries(patch || {})) {
    if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) next[k] = !!v;
  }
  fs.mkdirSync(path.dirname(FEATURES_FILE), { recursive: true });
  const tmp = `${FEATURES_FILE}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, FEATURES_FILE);
  return next;
}
