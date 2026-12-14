# v1.3.2 独立玩家验收封存

这是门槛和收集说明，**不表示已经通过**。不复用 v1.3.1 的 `ai-review.json`、报告或截图；原有美术素材的审批与历史发行证据不动。新的独立视觉结论也不授予新的美术审批。

1. 冻结候选源码，记录 40 位源码提交。在独立复核环境从同一提交的**最终 Web ZIP**运行 `npm run test:release`、`npm run test:players` 与 `npm run test:npc:browser`（`RESET_DIST` 指向拆包目录）。同时保留同提交的完整路线、Web/PWA 和 Windows 安装门槛。最终构建不能由报告文件自引用。
2. 原字节复制 `test-results/final-qa/players/player-actors.json` 和 `test-results/supporting-runtime/supporting-runtime.json` 到本目录，计算两份 JSON 的 SHA-256。两份报告必须绑定同一真实包的 `project.json`，12 名配角／48 次视口记录与四名具名玩家均要真实通过。
3. 独立审阅者实际读图和使用真实页面：至少覆盖雨夜教室主配取景、竖屏／短横屏、地图与手机线索、普通 CG 与异常剪影、存档及不可逆段。实际读图后选两份报告中的至少 8 张**不重复** PNG 存在 `screenshots/`，文件名和字节保持原样；每张写一条不少于 20 字的真实观察。再写至少六条不少于 20 字的独立玩家观察，标明具体场景和取舍。纯自动运行结果、脚本截图算法或先前不同构建的手机证据不能替代这次审阅。
4. 在冻结源码路径，针对**同一**拆包目录运行 `node scripts/check-final-review.mjs --subject`（仍设置 `RESET_DIST`），它只输出 subject 的源与运行包哈希、版本、内容指纹及源提交，不会替审阅者填写判断。后续证据提交不应改动这些哈希对应文件。
5. 实际审阅完成后，由审阅者记录 `ai-review.json`：`schema: 1`、`type: "ai-simulated-human"`、`status`、`reviewer`、ISO `reviewedAt`、`authorization: {quote, scope}`（用户真实的发布授权原话、v1.3.2 审阅范围；有真实的先前授权时可附 `priorQuote`）、`realHumanParticipants: "NOT_CLAIMED"`、`physicalDevices: "NOT_RUN"`（仅指本次独立浏览器记录，不抹去另外留档的真机验证）、`subject`、`observations`、`playerActorReportSha256`、`runtimeReportSha256`、`screenshots: [{file, source, sha256, observation}]`，其中 `source` 为 `player-actors` 或 `supporting-runtime`。只有确实通过时写 `PASS`。没有有效授权、独立观察或同包证据时，维持阻断。
6. 封存完成后再次执行 `npm run check:stable` 并等同提交的 Build、拆包 Web 和 Windows 均绿。此后才可创建不可移动的 v1.3.2 标签与公开资产；不改 v1.3.1 标签和资产。

## 回拨

在 `Deploy 回留 Web` 手动运行中指定 `release_tag: v1.3.1`，流程仍需核验公开 Release、原始 Web ZIP、SHA256、manifest 中逐个文件与线上实际可玩。不要重打包旧版或重做历史标签。v1.3.2 维持 v1.3.1 存档身份，回拨前仍建议从设置导出一份备份；真实同源升级、回拨和两端读档由正式旧包联测。
