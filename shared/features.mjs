/**
 * features.mjs —— n2v-kit 的统一开关（唯一配置）
 *
 * 文件：D:/dsh/n2v-kit/config/features.json
 * 用途：ask-gate / cost-gate / confirm-panel / 侧栏入口 的运行时开关。
 * 门控每次调用读一次（文件很小），改开关不必重启 DSH；侧栏入口的显示需刷新页面。
 */

/* --- 可移植根（2026-11-30）：所有本机绝对路径都可被环境变量覆盖 ---
 * N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI；未设置时回退到本机默认值（行为与旧版完全一致）。
 * install.ps1 会写入这四个用户级环境变量 ⇒ clone 到任意路径都能跑。 */
function n2vRoot(kind) {
  const d = { kit: 'D:/dsh/n2v-kit', projects: 'D:/dsh/n2v-projects', output: 'D:/dsh/output', ui: 'D:/dsh/script-to-video-ui' }
  const v = process.env['N2V_' + String(kind).toUpperCase()]
  return (v && String(v).trim()) || d[kind]
}

import fs from 'node:fs';
import path from 'node:path';

export const FEATURES_FILE = process.env.N2V_FEATURES_FILE || n2vRoot('kit') + '/config/features.json';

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
