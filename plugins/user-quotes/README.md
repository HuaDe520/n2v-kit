# user-quotes 鈥?椤圭洰绾с€岀敤鎴峰巻浠ｅ師璇濄€嶅彴璐?
閫愬瓧閲囬泦鐢ㄦ埛鍦ㄩ」鐩噷璇磋繃鐨勮瘽锛屾寜涓婚褰掑苟鎴愩€屽彛寰勫崱銆嶏紝鍐欒繘椤圭洰 `AGENTS.md` 鐨勫浐瀹氭锛?`sealed`锛堢嫭绔嬭瘎浼扮瓑锛夊彧瀛橀」鐩锛宎gent 鍙璁℃暟銆佷笉瑙佸師鏂囥€?
璁捐鏂囨。锛歚../../docs/USER-QUOTES-DESIGN.md`

## 鏁版嵁

| 浣嶇疆 | 鍐呭 |
|---|---|
| `<椤圭洰>/.user-quotes/open.jsonl` | open 鍘熻瘽锛堥€愬瓧锛? sealed 鐨?tombstone锛坄text:null`锛?|
| `<椤圭洰>/.user-quotes/index.json` | 鍥炲～娓告爣銆乸inned銆乻ealMode |
| `%DSH_HOME%/user-quotes/<slug>/sealed.jsonl` | sealed 鍘熸枃锛堥」鐩锛岃矾寰勪笉澶栨硠锛?|
| `<椤圭洰>/AGENTS.md` 鐨?`USER-QUOTES` 娈?| 鍙ｅ緞鍗★紙鏈鸿鐢熸垚锛屸墺1400 瀛楅绠楋級 |

## 浜轰晶 CLI

```powershell
node cli.mjs backfill --project <鍚峾璺緞>     # 澧為噺鍥炲～鍘嗗彶浼氳瘽锛堝箓绛夛級
node cli.mjs stats    --project <鍚?
node cli.mjs list     --project <鍚? --limit 10 [--q 璇峕 [--gen 28]
node cli.mjs canon    --project <鍚? --limit 15   # 鍙ｅ緞鍗￠瑙?node cli.mjs review   --project <鍚?              # 寰呰鍐崇殑鏀瑰彛寰勯」
node cli.mjs pin      --project <鍚? --id uq_...
node cli.mjs seal     --project <鍚? --id uq_... --reason independent-eval
node cli.mjs unseal   --project <鍚? --id uq_...
node cli.mjs super    --project <鍚? [--since 28]  # 鍚?sealed 鐨勫叏閲忚鍥撅紙浜虹湅锛?node cli.mjs sync     --project <鍚?               # 鎶婂彛寰勫崱鍐欒繘 AGENTS.md
```

闂ㄧ锛歚node _chk-quotes.mjs --project <鍚?`锛堝叚椤癸紝浠讳竴澶辫触 exit 1锛夈€?
## agent 渚?
鍙湁涓€涓伐鍏?`user_quotes(op=list|canon|review|stats|backfill|sync)`锛?- 鍙繑鍥?`visibility=open && status=active`锛?- `sealed` 鍙粰鏁伴噺锛?- **娌℃湁瑙ｅ皝鑳藉姏**锛屽彲瑙佹€у彧鏈変汉鑳芥敼銆?
## 宸茬煡杈圭晫

- 鍚屾満 shell 鑳借鍒?sealed 鏂囦欢锛堣矾寰勪笉澶栨硠涓嶇瓑浜庣墿鐞嗛殧绂伙級锛涢渶瑕佹洿寮哄彲鍔犻潤鎬佸姞瀵嗐€?- 瀛愪唬鐞嗕細璇濅笌涓讳細璇濆叡浜?cwd锛氬洖濉寜 `delegationDepth` 杩囨护锛屽惁鍒欎唬鏁颁細琚畻鎴?88 浠ｃ€?- 鎶曢€掓秷鎭紙`銆愯嚜鍔ㄤ氦鎺ャ€慲/`璇锋帴鎵?novel-to-video鈥锛夊湪鏃ュ織閲屼篃鏄?`source.kind=user`锛屽繀椤绘寜鏂囨湰鍓嶇紑鍓旈櫎銆?
## 自测（不需要重启 DSH）

```powershell
cd D:\dsh\n2v-kit\packages\n2v-kit
node plugins/user-quotes/selftest.mjs
```

覆盖 18 项：写入/去重/repeats、sealed 分层与 tombstone、AGENTS.md 幂等与无泄漏、
promote 的证据校验与泄漏拒绝、工具层 pply(fakeCtx) + execute()、真实项目只读回填。

## super 层（结论卡）

```powershell
node cli.mjs super   --project <名> --since 28        # 人看：open + sealed 全量
node cli.mjs promote --project <名> --scope 字幕 --evidence uq_g31_001,uq_g29_002 --text "结论：字幕切分粒度要更细（证据见 id）"
```

promote 会拒绝：证据 id 不存在、正文复述 sealed 原文。结论卡以 kind=evaluation / source=super / visibility=open 落库。

## 缓存守护

_chk-quotes.mjs 第⑦项：口径卡 24h 内变更 >3 次就报错——每次变更都会让 system prompt 前缀断裂，
整个上下文按未命中计费。writeAgentsBlock 只在内容真的变化时记一次（index.json 的 gentsHistory）。

## 分类（通用内核 + 场景预设）

内核（存储/可见性/去重/口径卡/注入/门禁）**不含任何领域词**；差异全在 `profiles.mjs`：

| profile | 适用 | 词表示例 | 口径卡预算 | 判定 |
|---|---|---|---|---|
| `n2v` | 长篇项目级连载 | 角色/配色/剧情/口型/小窗/出片 | 1400 字 / 20 行 | 路径在 `D:\dsh\n2v-projects` |
| `s2v` | 短篇（脚本→视频） | 脚本/分镜/首尾帧/画面提示词/运动提示词/角色一致 | 900 字 / 12 行 | 路径在 `D:\dsh\s2v-projects` 或 `%DSH_HOME%\stv-projects` |
| `generic` | 其它任意目录 | 需求/边界/偏好/工具/流程/质量 | 1200 字 / 15 行 | 兜底 |

`--kind n2v|s2v|generic` 可强制覆盖；工具侧参数名是 `scope`。
