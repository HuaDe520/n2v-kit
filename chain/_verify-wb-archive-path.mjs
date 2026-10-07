// _verify-wb-archive-path.mjs —— 用**运行时注入**的假数据验证「归档区」真的会出现
//
// 为什么不用真实数据：本项目会话当前没有"超 7 天无活动"的项 ⇒ 归档区自然为空，
// 那样测不出机制是否真的工作。**只在浏览器里改数据、不落盘、不动账本**（跑完即弃）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const URL = 'http://127.0.0.1:8898/p/' + encodeURIComponent('高武万族我在模拟中飞升未来') + '/workbench.html';
const OUT = '_qa-clips\\wb-archive-path.png';

const script = `
import json
from playwright.sync_api import sync_playwright
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page(viewport={'width':1500,'height':1100})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:'+m.text) if m.type=='error' and 'favicon' not in m.text else None)
    pg.goto(r'${URL}', wait_until='load', timeout=60000)
    pg.wait_for_timeout(2000)
    # ★ 只拦截 /confirm3/api，返回"含一条 40 天前未决项"的假数据（仅内存，不落盘）
    pg.route('**/confirm3/api*', lambda route: route.fulfill(
        status=200, content_type='application/json',
        body=json.dumps({'ok': True, 'overdueDays': 7, 'sessions': [{
            'sessionId': 'session-4254b93c-5451-4ce9-bff4-40433b9ac904',
            'presence': {'mode': 'active', 'hidden': False},
            'confirms': [{
                'id': 'ctest', 'sessionId': 'session-4254b93c-5451-4ce9-bff4-40433b9ac904',
                'title': '[合成测试] 40 天前建、期间无活动的未决项', 'question': '这条应该被自动化收进历史区',
                'stage': '其他', 'status': 'pending', 'createdAt': 1758000000000,
                'items': [{'id': 'x1', 'label': '测试项（未决）', 'text': '', 'image': '', 'ok': True, 'decided': False, 'comment': ''}]
            }]
        }]})))
    pg.click('button[data-act="confirm3"]', timeout=8000)
    pg.wait_for_timeout(2500)
    body = pg.inner_text('#cfBody2') if pg.query_selector('#cfBody2') else ''
    out['text'] = body[:600]
    out['hasArchive'] = ('历史/已归档' in body)
    out['activeZero'] = ('待处理 0 组' in body)
    out['archOne'] = ('历史 1 组' in body)
    # 展开历史区，确认那条在里面、且带「归档」按钮
    st = pg.eval_on_selector('#wbArchBox', 'el => { el.open = true; return el.innerText.slice(0,300) }') if pg.query_selector('#wbArchBox') else ''
    out['archText'] = st
    out['hasArchiveBtn'] = bool(pg.query_selector('[data-wbarchive]'))
    out['errors'] = errs[:5]
    pg.screenshot(path=r'${OUT}', full_page=False)
    b.close()
print(json.dumps(out, ensure_ascii=False))
`;
fs.writeFileSync('_tmp_pw_arch.py', script, 'utf-8');
try {
  const r = execFileSync(process.env.N2V_PY || 'python', ['_tmp_pw_arch.py'], {
    encoding: 'utf-8', maxBuffer: 1 << 24, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  const j = JSON.parse(r.trim().split('\n').pop());
  const ok = (c, m) => console.log((c ? '  ✅ ' : '  ❌ ') + m);
  console.log('=== 归档机制（合成数据，仅内存）===');
  ok(j.activeZero, '40 天无活动的项已从「待处理」移出（待处理 0 组）');
  ok(j.archOne, '进入「历史 1 组」');
  ok(j.hasArchive, '渲染出「🕰 历史/已归档」折叠区');
  ok(j.hasArchiveBtn, '每张卡带「🕰 归档 / ↩ 取回」手动按钮');
  ok((j.errors || []).length === 0, '无 JS 报错' + ((j.errors || []).length ? '：' + JSON.stringify(j.errors) : ''));
  console.log('  浮层文字:', String(j.text || '').replace(/\n/g, ' | ').slice(0, 260));
  console.log('  历史区文字:', String(j.archText || '').replace(/\n/g, ' | ').slice(0, 220));
  console.log('  截图:', OUT);
} catch (e) {
  console.error('失败:', String(e.stdout || e.message).slice(0, 700));
  process.exit(1);
}
