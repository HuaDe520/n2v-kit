# 技能宫殿索引报告（P1）

生成时间：2026-10-21T12:22:35.967Z

## 总览

- 宫：3 座（stv / n2v / shared）
- 房间：17（共享 1 / 查表 1）
- 桩位：210
- 日期精度：day 118 / month 3 / year 1 / file 88 / unknown 0
- 有触发条件：17 房；有相关门禁：16 房
- 门牌唯一：210 / 210
- 索引正文总量：152.9KB（正文仍在原 md）
- index.json 体积：106.5KB
- 结构问题：0

## 各宫各房

| 宫.房 | 类型 | 共享 | 桩位 | day/month/year/file/unknown | 触发 | 门禁 |
|---|---|---|---|---|---|---|
| stv.anima-image | numbered |  | 39 | 10/0/0/29/0 | ✅ | ✅ |
| stv.encoding-paths | numbered |  | 5 | 5/0/0/0/0 | ✅ | ✅ |
| stv.ffmpeg-assemble | numbered |  | 21 | 12/0/0/9/0 | ✅ | ✅ |
| stv.gates-and-wiring | numbered |  | 10 | 10/0/0/0/0 | ✅ | ✅ |
| stv.gpu-coordination | numbered |  | 5 | 5/0/0/0/0 | ✅ | ✅ |
| stv.h3-video | numbered |  | 40 | 13/0/1/26/0 | ✅ | ✅ |
| stv.handwritten-data | numbered |  | 24 | 11/0/0/13/0 | ✅ | ✅ |
| stv.pipeline-accounts | numbered |  | 23 | 12/0/0/11/0 | ✅ | ✅ |
| n2v.n2v-experience-system | scenes |  | 4 | 4/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-form-baseline | numbered |  | 1 | 1/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-handoff-ledger | scenes |  | 15 | 15/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-platform-publish | scenes |  | 4 | 4/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-reading-intake | scenes |  | 6 | 6/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-video-read | scenes |  | 5 | 5/0/0/0/0 | ✅ | ✅ |
| n2v.n2v-workbench-panel | scenes |  | 3 | 3/0/0/0/0 | ✅ | ✅ |
| shared._reference | lookup |  | 0 | 0/0/0/0/0 | ✅ | ❌ |
| shared.script-adapt | numbered | ✅ | 5 | 2/3/0/0/0 | ✅ | ✅ |

## 路线

| 路线 | 动作 | 停靠 | 共享/查表 | 门禁 |
|---|---|---|---|---|
| stv.h3-video | 提交 H3 视频任务（含重渲/批量/插队） | 40 |  | ✅ |
| stv.anima-image | 提交出图任务（首帧/定妆/场景/界面） | 39 |  | ✅ |
| stv.ffmpeg-assemble | 改拼装脚本 / 字幕 / 混音 / 画中画 | 21 |  | ✅ |
| stv.script-adapt | 要写/改改写稿 / 要从原文直接进分镜之前 | 5 | 共享 | ✅ |
| stv.handwritten-data | 手写批次 JSON / 加字段开关 / 写脚本 / 动路径 | 24 |  | ✅ |
| stv.encoding-paths | 写 .cmd/.ps1/.mjs / 传路径 / 跨进程传参 | 5 |  | ✅ |
| stv.gpu-coordination | 提交 GPU 任务前 / 开第二个会话同时干活 | 5 |  | ✅ |
| stv.gates-and-wiring | 写/改自检门禁 / 把门禁接到驱动上 / 给分册起名 | 10 |  | ✅ |
| stv.pipeline-accounts | 改账本与门禁 / 动台词 / 接手上代 / 同步工作台 | 23 |  | ✅ |
| stv._reference | 找模型路径 / 服务命令 / 现成工具 | 0 | 共享查表 | ❌ |
| n2v.n2v-reading-intake | 导入正文 / 抓番茄 / 判连载还是完结 / 处理"只有 170 字残章" | 6 |  | ✅ |
| n2v.n2v-platform-publish | 发布 / 判授权与合规 / 参考同行做法与成本锚点 / 调研新工具链 | 4 |  | ✅ |
| n2v.n2v-workbench-panel | 建或重建工作台 / 改确认面板 / "点了不通过意见就没了" | 3 |  | ✅ |
| n2v.n2v-handoff-ledger | 换代会话 / 写交接单 / 改账本 / 动状态文字 / 验收"会改账"的接口 | 15 |  | ✅ |
| n2v.n2v-experience-system | 压缩或重构经验仓库 / 新增必读手册 / 怀疑"规范写了没人读" | 4 |  | ✅ |
| n2v.n2v-form-baseline | 定集长/镜头时长/字幕粒度/解说密度 / 拿一部现成成片对标 / 怀疑"我们为什么不如别人" | 1 |  | ✅ |
| n2v.n2v-video-read | 读视频 / 视频教程取信息 / 视频转文字 / 抓视频画面当参考（禁止只看简介） | 5 |  | ✅ |
| n2v.script-adapt | 把分集稿改编成"能演的剧本"（对白/动作/扩写比）/ 要从原文直接进分镜之前 | 5 | 共享 | ✅ |

## 发现的问题

- 无
