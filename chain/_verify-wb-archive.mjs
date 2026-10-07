// _verify-wb-archive.mjs —— 工作台「确认浮层」作用域 + 归档 的端到端验证（CDP 无头 Edge）
//
// 要证明四件事：
//  ① 浮层**不再混入别的项目的确认项**（用户实测过：苏心之恋的少女基准脸出现在本项目工作台）
//  ② 浮层显示「只显示本项目会话 …」的作用域说明
//  ③ 出现「🕰 历史/已归档」区（手动+自动归档落地）
//  ④ 页面无 JS 报错
// 只读验证：不改任何账本；结束时关闭浏览器。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// ⚠️ 用**系统 python**（playwright 装在它上面）；ComfyUI 的 venv 里没有 playwright（已实测）。
const PYBIN = process.env.N2V_PY || 'python';
// 正确的服务 URL 形如 `/p/<项目名>/workbench.html`（照启动器 serve-workbench.mjs 的路由）
const URL = 'http://127.0.0.1:8898/p/' + encodeURIComponent('高武万族我在模拟中飞升未来') + '/workbench.html';
const OUT = 'D:\\dsh\\n2v-projects\\高武万族我在模拟中飞升未来\\_qa-clips\\wb-overlay-check.png';

const script = `
import sys, json
from playwright.sync_api import sync_playwright
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page(viewport={'width':1500,'height':1000})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console.'+m.type+':'+m.text) if m.type=='error' else None)
    pg.goto(r'${URL}', wait_until='load', timeout=60000)
    pg.wait_for_timeout(2500)
    # 打开确认浮层
    try:
        pg.click('button[data-act="confirm3"]', timeout=8000)
    except Exception as e:
        out['clickErr'] = str(e)[:200]
    pg.wait_for_timeout(3500)
    body = pg.inner_text('#cfBody2') if pg.query_selector('#cfBody2') else ''
    out['overlayText'] = body[:1500]
    out['hasSuxin'] = ('苏心' in body)
    out['hasScope' ] = ('只显示本项目会话' in body)
    out['hasArchive'] = ('历史/已归档' in body)
    out['hasNoBind'] = ('未找到本项目绑定会话' in body)
    html = pg.inner_html('#cfBody2') if pg.query_selector('#cfBody2') else ''
    out['imgCount'] = html.count('<img')
    out['errors'] = errs[:6]
    pg.screenshot(path=r'${OUT}', full_page=False)
    b.close()
print(json.dumps(out, ensure_ascii=False))
`;

fs.writeFileSync('_tmp_pw_wb.py', script, 'utf-8');
try {
  const r = execFileSync(PYBIN, ['_tmp_pw_wb.py'], {
    encoding: 'utf-8', maxBuffer: 1 << 24, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  const j = JSON.parse(r.trim().split('\n').pop());
  const ok = (c, m) => console.log((c ? '  ✅ ' : '  ❌ ') + m);
  console.log('=== 工作台确认浮层验证 ===');
  ok(!j.hasSuxin, '不再混入「苏心之恋」的确认项' + (j.hasSuxin ? '（仍有！）' : ''));
  ok(j.hasScope, '显示作用域说明「只显示本项目会话 …」');
  ok(!j.hasNoBind, '未出现「未找到绑定会话」告警');
  ok(j.hasArchive, '出现「🕰 历史/已归档」区（手动+自动归档已落地）');
  ok((j.errors || []).length === 0, '页面无 JS 报错' + ((j.errors || []).length ? '：' + JSON.stringify(j.errors) : ''));
  console.log('  浮层内图片数 =', j.imgCount, '（本项目会话的确认项配图）');
  console.log('  截图:', OUT);
  console.log('  浮层文字前 400 字:', String(j.overlayText || '').slice(0, 400).replace(/\n/g, ' | '));
} catch (e) {
  console.error('验证脚本失败:', String(e.stdout || e.message).slice(0, 600));
  process.exit(1);
}
