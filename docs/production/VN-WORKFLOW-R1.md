# RESET · VN 共用工作流 R1

本轮为制作工作流优化（2026-10-30），配置为 [workflow.json](../../.vn/workflow.json)。源码版本、平台结果与内容品质分别记录；本轮配置接入没有为玩家程序新增发行版本。

## 本作适配

- 技术：VN Engine v2 0.3.0 pinned / WebView2。
- 正文/工程来源：`game/content/manifest.json`、`game/content/chapters/*.json`、`game/content/runtime.json`、`game/assets/manifest.json`、`ENGINE.lock.json`。
- 身份与语义：ENGINE.lock.json 保持 15c101e0d2b2c1e40dbc36d7a0c1a246d102b52c；审批/映射不能代替真实 line frame 与 DOM 显示。
- 本作 AGENTS 与验收规范继续控制运行行为。跨仓复用时保留故事、台词、资产、存档、应用与 PWA scope 的独立身份。

## 复用入口

共用方法、来源对照及检查工具由 [VN-Engine-v2 / R1](https://github.com/AureliusWu/VN-Engine-v2/blob/main/docs/portfolio/R1-REUSE.md) 维护。用同一份 `tools/vn_portfolio.py` 对本仓目录执行只读检查；它只查入口、声明命令、正文文件 SHA256 与三仓共用文件漂移，绝不执行配置命令。

```sh
python3 /path/to/VN-Engine-v2/tools/vn_portfolio.py /path/to/RESET
```

六仓全量检查额外加 `--require-all` 并传入六个目录。`PASS` 只表示工作流清单有效，`runtimeStatus=NOT_RUN`、`releaseStatus=NOT_ASSESSED`。真实平台门禁仍用下列入口，按任务范围与原有规范执行；浏览器入口可能需要先构建并启动对应服务，CI 工作流保留完整环境和前置步骤。

- `npm run check:release`
- `npm run check:stable`
- `npm run test:routes`
- `npm run test:npc:browser`

## 断点与回馈

开始时读取最新 main、AGENTS、本作规范、上述配置与已有进度记录；以当前 source SHA / 包 SHA 核对证据时效。保留原有未提交工作和失败记录。结束时记录触发条件、修复、来源提交/文件/哈希、接收方适配、实际执行命令及尚未执行的平台项。

资源完成链统一为：文件存在 → 正文引用 → 原生运行实际触发 → 显示/播放正确 → 独立质量审阅。立绘重点检查通话、旁白、离屏、角色切换与 CG；可见性规则读取本作，避免把上一角色残留或有意隐藏误判为素材缺失。

本次只接入检查配置与可发现入口；运行逻辑、剧本、媒体、旧验收与稳定发行证据保持其原有身份。本轮具体执行范围见中央 R1 报告，不把历史 Web/Windows 通过写成本次重测。

## 2026-12-14 · Web 发行目录与清单双向核验（工具改动）

基线为 main `1ceab56c27dfd8ebe90ac5fd199783a1504cbf79`，引擎保持锁定的 0.3.0。本轮只改发行前检查和本地测试，不改玩家端、正式包、旧标签或封存证明。

- 触发条件：Web ZIP 读取整个 dist，而此前 `scripts/check-release.mjs` 重点检查列明的美术、运行入口与引用。临时副本另放普通文本、重复一条记录、漏列一个文件、声明缺失文件、等长修改或改变字节数，原脚本均未拒绝。
- 现在 `scripts/release-inventory.mjs` 逐文件核对实际目录、唯一名称、大小和 SHA-256，清单自身不参与自校验；原有素材来源、剧情与离线缓存检查继续生效。在干净的 dist 上执行，日志与本地调试文件请放在目录外。
- Node 22 下运行 `npm run build`、`npm run check:release`、`npm run test:release`；本轮复核 181 个输出文件与修改前一致，六项异常输入均被拦下，完整正常包通过，113 项回归通过。未重新打包或上传稳定版。
- 现有 `npm run check:stable` 未通过：它使用 v1.3.2 封存审阅；main 的 #47 已改变 `tests/pages-live.mjs`，与审阅记录不一致。与基线逐一核对 46 个审阅源文件，本改动未修改其中任何一个；17 个审阅包文件相符。主线后续发布须履行对应版本的独立审阅，不改写旧凭据。
