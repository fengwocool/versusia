# 开发指南

## 环境

- Windows 10/11 x64
- Node.js 22+
- npm（随 Node 安装）

## 常用命令

```bash
npm install
npm run build          # 构建渲染层与核心解析器
npm test               # 运行 tests/ 下全部单元测试与回归用例（node:test）
npm run start          # 构建后启动真实游戏模式
npm run demo           # 构建后启动本地演示模式
npm run electron       # 直接启动已构建版本
npm run pack           # 构建并生成 NSIS 安装包
npm run pack:dir       # 生成免安装目录版
npm run wiki:auto      # 同步灰机 Wiki 新增页面
```

## 构建产物

- `dist-renderer/`：Vue 渲染层
- `dist-main/core.mjs`：核心解析器
- `release/Versusia-<version>-win-x64-setup.exe`：Windows 安装包

## 调试参数

```bash
# 指定初始页面
node_modules/electron/dist/electron.exe . --demo --view=party

# 指定用户数据目录（不读写真实用户数据）
node_modules/electron/dist/electron.exe . --demo --user-data-dir=C:/tmp/versusia-dev

# 实机模式自动截图（输出 ui.png / game.png / game2.png / full.png；使用独立数据目录避免写入真实数据）
node_modules/electron/dist/electron.exe . --user-data-dir=C:/tmp/versusia-dev --view=dashboard --screenshot-dir=./docs/screenshots --screenshot-delay=15000

# 养成页可指定初始标签页（characters / weapons / summons）
node_modules/electron/dist/electron.exe . --user-data-dir=C:/tmp/versusia-dev --view=characters --tab=weapons --screenshot-dir=C:/tmp/versusia-shot-weapons --screenshot-delay=15000
```

支持的 `--view=`：`dashboard`、`bookmarks`、`combat`、`history`、`drop`、`party`、`characters`、`artifact`、`odiant`、`gacha`、`dungeon`、`patient`、`profiles`、`settings`。

文档截图建议使用真实用户数据的临时副本与完整登录态生成，并将每次输出的 `full.png` 复制为 `docs/screenshots/<模块名>.png`，避免把账号数据库本体提交到仓库。

## 图标生成

```bash
node_modules/electron/dist/electron.exe scripts/generate-icon.mjs
```

脚本读取 `assets/icon.svg`，生成 `assets/icon-16/48/128/256.png` 与 `assets/icon.ico`。

## Wiki 数据同步

- `scripts/wiki-sync.mjs` 从灰机 Wiki 抓取角色、武器、召唤石页面并写入 `src/i18n/wiki/`
- `scripts/wiki-cache/` 保存原始索引与进度
- `npm run wiki:auto` 增量同步新增页面
- 应用内「养成 → 更新数据库」会从 huiji 检查页面列表并从 gamewith 抓取评分，结果写入用户 SQLite

## 目录说明

- `electron/`：主进程与核心解析器
- `src/components/`：功能页面组件
- `src/i18n/wiki/`：Wiki 派生数据（角色、武器、召唤石、素材目录、评分）
- `assets/`：应用图标
- `build/`：NSIS 自定义安装脚本
- `shared/`：主进程 / 核心解析器 / 渲染层共用的纯逻辑（技能学习状态、素材分页合并、领域 / 极星解析）
- `tests/`：基于 `node --test` 的单元测试与回归用例（fixture 内联在测试文件中）
- `docs/`：用户文档、架构文档、发布文档与截图
- `scripts/`：构建辅助与 Wiki 同步脚本

## 代码约定

- 不提交 `node_modules/`、`release/`、`dist-renderer/`、`dist-main/` 与日志文件
- 修改核心状态后遵循 `state.ts` → `runtime.ts` 快照 → 组件消费的链路
- 渲染层新增图片资源统一走 `gameAssets.js` 的缓存协议，避免绕过本地缓存
- 修改品牌名称时同步更新 `electron/branding.mjs` 与旧数据迁移逻辑
