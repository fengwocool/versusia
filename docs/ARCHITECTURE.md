# 架构说明

## 总体架构

项目采用 Electron 三进程结构：

```text
┌──────────────────────────────┐
│ Electron 主进程 (main.mjs)    │
│  - 窗口 / WebContentsView     │
│  - CDP 采集 / 代理 / 持久化   │
│  - 核心运行时 (core.mjs)      │
│  - 通知 / 更新 / 用户脚本     │
└───────────┬──────────────────┘
            │ IPC (preload.cjs)
┌───────────▼──────────────────┐
│ Vue 3 渲染层 (dist-renderer)  │
│  - 工作台外壳 App.vue         │
│  - 各功能页面 components/     │
└──────────────────────────────┘
            │ WebContentsView
┌───────────▼──────────────────┐
│ 游戏视口 (game-preload.cjs)   │
│  - 独立持久化分区             │
│  - 鼠标→触摸滑动桥接          │
│  - 画面裁切 / 用户脚本注入    │
└──────────────────────────────┘
```

## 主进程模块

- `electron/main.mjs`
  - 创建主窗口与最多两个 `WebContentsView` 游戏视口
  - 为每个游戏视口附加 `webContents.debugger` CDP，监听网络请求、响应体和 WebSocket 帧
  - 调用核心运行时解析响应，合并写入 SQLite，并通过 IPC 广播界面状态
  - 处理配置、账户切换、代理、更新、通知、日志、诊断与备份
- `electron/core/`
  - 原版核心解析器与状态层（TypeScript）
  - `runtime.ts` 负责初始化、状态快照、视图快照与状态修改
  - 通过 Vite 打包为 `dist-main/core.mjs`，状态使用 SQLite 的 `core:*` 键持久化
- `electron/preload.cjs`
  - `contextBridge` 暴露 `window.tarou` API
  - 渲染层不直接接触 Node / Electron 模块
- `electron/game-preload.cjs`
  - 通过 `window.tarou` 以外的独立通道注入游戏页面
  - 提供鼠标→触摸滑动、横向滚动、画面裁切缩放与用户脚本注入
- `electron/storage.mjs`
  - 基于 `node:sqlite` 的 KV 存储（`persist` 表 / `kv` 表）与备份接口
- `electron/branding.mjs`
  - 应用显示名、用户数据目录与旧目录迁移（支持 `Grancypher` / `tarou-desktop-prototype` → `Versusia`）
- `electron/character-ratings.mjs` / `electron/wiki-database.mjs`
  - gamewith 评分抓取与 huiji Wiki 数据更新

## 数据采集与解析链路

1. 游戏视口通过 CDP 监听 `Network.responseReceived` / `loadingFinished` / `webSocketFrameReceived`
2. 读取响应体（限制大小），按域名与接口分类
3. 将响应体传给 `parseCoreGameEvent`，由核心解析器更新状态
4. WebSocket 帧传给 `parseCoreWebSocket`
5. 主进程合并核心同步（`scheduleCoreSync`，200ms 防抖），更新界面状态并广播
6. 渲染层在状态版本变化后经 420ms 防抖请求 `core:get-snapshot`，更新当前页面数据

### 游戏接口采集补充

- 养成列表 / 详情：`/npc/list/*`、`/npc/npc/*`、`/npczenith/content/index`、`/npczenith/bonus_list/*`、`/weapon/list/*`、`/summon/list/*`
- 角色技能：解析 `ability[1..4]` 时保留 `slot` 与 `rawFields`；运行时快照通过 `shared/game-progress.mjs` 统一归一化 `learned`（`true` / `false` / 未知 `null`，未知值保留原始字段），未学习技能在渲染层灰显，第 4 技能未学习时 `4技能解放` 阶段不视为完成
- 角色状态：运行时快照输出 `evolution`、`domainLevel`、`polarisLevel` 等字段；终突优先按 `evolution >= 5`（5★最终上限解放）判断，旧快照缺少 `evolution` 时回退为 `isAugment && level >= 100`
- 素材库存：`/item/article_list/{page}`、`/item/article_list_by_filter_mode`；`page=1` 作为刷新起点重置库存，后续页与筛选接口在既有库存上合并；自动刷新按响应中的总页数从第 1 页顺序拉取并合并，无法确认总页数时只拉第 1 页，用户后续触发的分页响应仍会合并写入 `core:localMaterialList`
- 十贤者至贤之领域：`/rest/npcevoker/evoker_list/{角色ID}/1`，兼容顶层 / `option.evoker` / `data.evoker` 响应；`domainLevel` 只按已知阶段容器的 `is_open` 节点计算，`requirement_title_level` 仅写入 `domainRequirementLevel`；异常或缺字段时保留旧值并记录告警
- 十天众极星之光迹：`/rest/npcnumbers/numbers_list/{角色ID}`，自动读取按 `masterId` → `paramId` 回退并校验响应结构；`requirement_title_level` / `level` 缺失或非法时保留旧值并记录告警
- 进度未知状态：运行时快照对未读取的 `domainLevel` / `polarisLevel` 输出 `null`，渲染层恢复「进度未读取，按未完成计算」提示，不再硬编码为已知 0

### 持久化键

- 原型数据：`player`、`battle`、`events`、`stats`、`settings`、`window`、`bookmarks`、`userScripts`、`gameProxy` 等
- 核心状态：`core:*`（如 `core:localNpc`、`core:localWeaponList`、`core:localSummonList`、`core:localDeck`、`core:battleRecord`、`core:battleRecordLimit`、`core:characterLbPlans`、`core:localMaterialList`、`core:localMaterialListUpdatedAt` 等）
- 应用级扩展：`dropGoals`、`partyLoadouts`、`characterRatingsSync`、`databaseSync`、`characterLbPlans`

## 渲染层结构

- `src/App.vue`：工作台外壳、游戏布局、状态订阅与核心视图刷新
- `src/components/`：每个功能页面对应一个独立 Vue 组件，按需挂载
- `src/i18n/`：中文翻译词库与 Wiki 派生数据（角色、武器、召唤石、素材、十贤者 / 十天众素材需求等）
- `src/gameAssets.js`：官方资源 URL 与本地缓存协议封装

渲染层使用 `shallowRef` 持有核心视图快照，避免大对象深度代理；快照缓存延迟写入 `localStorage`，降低主线程序列化卡顿。

## 性能设计

- 游戏视口开启 GPU 光栅化与零拷贝开关（硬件加速开启时）
- 主窗口启用 `backgroundThrottling`，最小化 / 失焦时降低定时器与渲染开销
- 游戏视口显式保持 `backgroundThrottling: false`，双视口仅在启用时参与渲染；隐藏窗格自动节流
- 核心状态同步、界面广播、快照刷新与缓存写入均采用防抖 / 延迟合并
- 页面隐藏时暂停核心视图刷新，恢复可见后再刷新
- 隐藏工作台时暂停核心快照与状态广播，并收缩主窗口

## 安全边界

- 渲染层启用 `contextIsolation`、关闭 `nodeIntegration`
- 游戏视口仅允许游戏域名导航，外链交给系统浏览器
- 用户脚本受元数据白名单与域名匹配约束，GM 请求经过 `@connect` 校验
- 所有数据本地存储，不包含云端上传代码
