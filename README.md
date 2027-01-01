# 维萨西娅 · Versusia

面向 Windows 的《碧蓝幻想》（Granblue Fantasy）桌面助手，基于 Electron + Vue 3 构建。将游戏页面嵌入桌面窗口，通过 CDP 采集游戏接口与 WebSocket 数据，在本地提供战斗解析、掉落统计、编成查看、养成档案、抽卡记录、肉鸽地图等功能，所有数据与账号状态都保存在本机。

> 本项目是非官方爱好者工具，与 Cygames / 碧蓝幻想官方无关。游戏内图片、名称与数据的版权归原权利方所有。

![维萨西娅概览](docs/screenshots/dashboard.png)

## 功能概览

- **双游戏视口**：支持单窗口 / 双窗口并排，共享同一账号登录态，可切换采集当前焦点窗口或同时采集并去重
- **实时战斗解析**：Boss 血量、回合、倒计时、特殊技 / 试炼条件、敌方 Buff、角色与召唤石技能、伤害构成、时间线、房间成员贡献
- **战斗记录**：自定义保留场次，记录编成快照（武器盘、召唤石、角色 Limit Bonus 方案、觉醒、追加强化、神器），支持导出 JSON / CSV
- **掉落统计与素材目标**：每日素材、AP / AAP / BP 消耗、历史掉落、区间统计、Wiki 素材分类与长期目标提醒
- **队伍信息**：读取当前编成的主角、职业、角色、武器盘、召唤石与效果强化，武器技能图标与技能等级完整展示
- **养成档案**：角色 / 武器 / 召唤石全部 Wiki 数据，采用与游戏一致的横向卡面，支持搜索、属性 / 稀有度 / 系列 / 限定类型等筛选，默认隐藏未获得；未学习技能图标灰显，角色优先按 5★最终上限解放判断终突（旧快照缺少 evolution 时兼容回退）；内置角色 / 召唤石评分，支持从 huiji 与 gamewith 更新数据库
- **十贤者 / 十天众养成素材**：按当前等级、上限解放、第 4 技能学习状态、至贤之领域等级与极星之光迹等级计算剩余养成素材，读取并分页合并游戏内素材库存、标出持有缺口，支持手动刷新库存与领域进度
- **神器 / 禁祸 / 抽卡 / 肉鸽 / 标记 / 账户**：对应游戏数据的查看、筛选、记录与管理
- **桌面能力**：全局快捷键、老板键、置顶、透明度、画面裁切、最小化到系统托盘、独立游戏代理、用户脚本、多账户配置、书签、更新检测、诊断报告、SQLite 备份与恢复
- **性能优化**：游戏视口独立 GPU 光栅化与零拷贝开关、主窗口后台节流、核心快照合并刷新、界面缓存延迟写入、隐藏工作台暂停无谓刷新

## 程序截图

| 概览 | 战斗 |
| --- | --- |
| ![概览](docs/screenshots/dashboard.png) | ![战斗](docs/screenshots/combat.png) |

| 战斗记录 | 掉落 |
| --- | --- |
| ![记录](docs/screenshots/history.png) | ![掉落](docs/screenshots/drop.png) |

| 队伍 | 养成 · 角色 |
| --- | --- |
| ![队伍](docs/screenshots/party.png) | ![养成角色](docs/screenshots/characters.png) |

| 养成 · 武器 | 养成 · 召唤石 |
| --- | --- |
| ![养成武器](docs/screenshots/weapons.png) | ![养成召唤石](docs/screenshots/summons.png) |

| 神器 | 禁祸 |
| --- | --- |
| ![神器](docs/screenshots/artifact.png) | ![禁祸](docs/screenshots/odiant.png) |

| 抽卡 | 肉鸽 |
| --- | --- |
| ![抽卡](docs/screenshots/gacha.png) | ![肉鸽](docs/screenshots/dungeon.png) |

| 设置 |  |
| --- | --- |
| ![设置](docs/screenshots/settings.png) |  |

> 截图为实机模式运行并读取本地真实数据生成，游戏视口为实际游戏页面；截图中的账号与数据仅用于展示。

## 快速开始

### 环境要求

- Windows 10 / 11 x64
- Node.js 22+（仅源码运行与构建需要）
- 网络可访问游戏页面与相关 Wiki

### 安装依赖并运行

```bash
npm install
npm run build
npm run start      # 真实游戏
npm run demo       # 本地演示模式
```

也可以直接双击项目根目录的 `start.bat`（真实游戏）或 `demo.bat`（演示模式），脚本会自动检查 Node 与依赖。

### 安装包

`npm run pack` 会在 `release/` 下生成 Windows NSIS 安装包：

```text
release/Versusia-0.2.1-win-x64-setup.exe
```

安装包为当前用户安装，允许选择安装目录，不删除用户数据。更多发布与上传 GitHub 的步骤见 [docs/RELEASE.md](docs/RELEASE.md)。

## 文档目录

- [docs/USER_GUIDE.md](docs/USER_GUIDE.md)：用户使用说明、页面功能、快捷键、设置项与常见问题
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：项目架构、数据采集链路、核心解析器、存储与性能设计
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)：开发环境、构建、调试、Wiki 数据同步与目录结构
- [docs/RELEASE.md](docs/RELEASE.md)：打包、GitHub 发布、更新配置与迁移说明
- [docs/CHANGELOG.md](docs/CHANGELOG.md)：版本变更记录

## 目录结构

```text
electron/               主进程与预加载
  main.mjs              窗口、游戏视口、CDP 采集、IPC、存储、通知、更新
  preload.cjs           渲染层安全 API 桥
  game-preload.cjs      游戏页面增强（鼠标→触摸滑动、裁切、用户脚本注入）
  core/                 原版核心解析器（TypeScript，打包为 dist-main/core.mjs）
  branding.mjs          品牌名称与用户数据目录迁移
  character-ratings.mjs gamewith 评分抓取
  wiki-database.mjs     huiji Wiki 数据库更新抓取
  storage.mjs           SQLite（node:sqlite）持久化
  diagnostics.mjs       诊断报告
  backup.mjs            数据备份格式
  update.mjs            版本与更新检查
  userscripts.mjs       用户脚本存储与校验
src/                    Vue 3 渲染层
  App.vue               工作台外壳、游戏窗格布局与状态同步
  components/           各功能页面组件
  i18n/                 本地中文翻译与 Wiki 数据
  styles.css            主题与全局样式
scripts/                Wiki 同步、图标生成脚本
assets/                 应用图标与静态资源
docs/                   文档与截图
build/                  NSIS 安装脚本
```

## 数据与隐私

- 所有账号配置、Cookie、解析数据、设置、日志均保存在本机用户数据目录 `%APPDATA%\Versusia`
- 不提供云端账号或数据上传；只访问游戏页面、游戏官方 CDN、灰机 Wiki、gamewith 等必要网络资源
- 从旧版本 `Grancypher` / `tarou-desktop-prototype` 升级时，首次启动会自动迁移旧数据目录并保留原有数据库与登录状态
- 详细说明见 [docs/USER_GUIDE.md](docs/USER_GUIDE.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## 参与开发

欢迎提交 Issue 与 Pull Request。开发、调试及数据更新方式见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 免责声明

本项目仅供学习与个人便利使用，请遵守游戏用户协议与当地法律法规；因使用本工具产生的账号或数据风险由使用者自行承担。
