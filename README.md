# 回留 / RESET

<!-- project-badges:start -->
[![Version](https://img.shields.io/github/v/tag/AureliusWu/RESET?sort=semver&style=flat-square&label=version)](https://github.com/AureliusWu/RESET/tags) [![Build](https://github.com/AureliusWu/RESET/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/AureliusWu/RESET/actions/workflows/build.yml) [![Last commit](https://img.shields.io/github/last-commit/AureliusWu/RESET?style=flat-square)](https://github.com/AureliusWu/RESET/commits/main) [![License](https://img.shields.io/github/license/AureliusWu/RESET?style=flat-square)](LICENSE.md)
<!-- project-badges:end -->

当前源码版本：`1.3.2`，运行包版本 `reset-v1.3.2`。Web/PWA + Windows x64；实际发行与线上版本以已公开的稳定 Release 为准。

> 有些选择可以重来，有些人却只能遇见一次。

发生在架空城市“梧城”的现代校园视觉小说，围绕读档、记忆残响、都市灵异、恋爱、多周目与“无法重来的选择”展开；关键节点包含少量可操作的 2D 实时战斗。

[稳定 Release](https://github.com/AureliusWu/RESET/releases/latest) · [在线试玩](https://aureliuswu.github.io/RESET/) · Web/PWA 仅使用已验证原始发行包

## 当前内容

- 共通线、六角色 Normal End、关键 Bad End、True Route / True End 已闭环。
- 82 个场景、六位女主与 supporting cast 正式运行时立绘。
- 背景、CG、音乐、音效、章节卡与跨读档 Meta。
- 6 个手动存档槽、快速存档、Ending Collection 与 CG Gallery。
- Web/PWA 离线缓存与 Windows 自包含宿主。
- True Route 含不可逆区间与独立存档 / Meta 规则。

## 引擎与构建

锁定 `AureliusWu/VN-Engine-v2` v0.3.0：

`15c101e0d2b2c1e40dbc36d7a0c1a246d102b52c`

需要 Node.js 22+。将引擎仓库检出到上述提交后放在同级的 `VN-Engine-v2/`，或把 `VN_ENGINE_PATH` 指向该检出目录。在引擎目录执行 `npm ci`。运行浏览器回归前，也在引擎目录执行 `npx playwright install chromium`。

回到本仓库根目录执行下列命令。根目录锁文件对应本作品脚本，构建依赖由引擎自身的锁文件管理。

```bash
npm ci --ignore-scripts
npm run build
npm run check:stable
npm run test:release
npm run test:routes
npm run test:browser
npm run test:players
```

v1.3.2 保留 v1.3.1 存档身份，支持同源升级及回拨，备份无需原地改写。旧版升级／回拨浏览器测试须提供已核验 SHA-256 的旧 ZIP（`RESET_PREVIOUS_WEB_ZIP`）及其拆包目录（`RESET_PREVIOUS_DIST`）。

完整候选验证见 [Build 回留](.github/workflows/build.yml)。

## AI / 维护者入口

修改前先读 [AGENTS.md](AGENTS.md)。

- 正文事实源：`game/content/chapters/01.json` 至 `07.json`，加载顺序见 `game/content/manifest.json`。
- 资产事实源：`game/assets/manifest.json`。
- 角色视觉验收事实源：`game/assets/4k/visual-acceptance.json`。
- 引擎锁定：`ENGINE.lock.json` 与上方精确提交。
- 跨仓制作：`docs/production/VN-WORKFLOW-R1.md`、`.vn/workflow.json`。
- [版本变更](CHANGELOG.md)、[v1.3.2 说明](CHANGELOG_v1.3.2.md)、[立绘巡检](docs/production/PORTRAIT-FRAMING-AUDIT-2026-12-14.md)和[独立验收封存说明](docs/evidence/frontend-v1.3.2/README.md)。

严格保持 `TECH_READY != ART_READY`：构建、尺寸、哈希或截图通过不能单独授予视觉验收 PASS。不要移动历史稳定 tag / Release，不要替换已授权角色美术，也不要把浏览器模拟写成实体设备实测。

README 只保留当前作品、构建入口和 AI 真相源；历史轮次、验收流水、兼容版本列表和资产统计继续放在 `docs/`、Release 与 Git 历史中。

## License

《回留》内容与专属资产许可见 `LICENSE.md`；VN Engine v2 采用其独立 MIT License。
