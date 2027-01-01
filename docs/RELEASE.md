# 发布与 GitHub 上传指南

## 本地打包

```bash
npm install
npm run pack
```

产物：

```text
release/Versusia-0.2.0-win-x64-setup.exe
```

项目仅保留当前版本的安装包，不提交 `release/` 目录到 Git。未配置代码签名时 Windows SmartScreen 可能提示未知发布者。

## 初始化 Git 仓库

```bash
git init
git add .
git commit -m "release: 维萨西娅 0.2.0"
git branch -M main
git remote add origin https://github.com/<your-name>/<repo>.git
git push -u origin main
```

`.gitignore` 已排除依赖、构建输出、安装包、日志和临时文件。

## 发布 GitHub Release

1. 推送版本标签（如 `0.2.0`），GitHub Actions 会自动构建安装包、创建或更新对应 Release
2. 也可在 GitHub 仓库手动创建 Release，Tag 使用版本号，并上传 `release/Versusia-0.2.0-win-x64-setup.exe`
3. 应用内更新检测默认使用 `fengwocool/versusia`，仓库根目录维护 `changelog.json`；如需更换发布仓库，可在「设置 → 脚本与关于 → 关于与更新」修改
4. 更新资产名称需与 `electron/update.mjs` 中的规则一致：
   - Windows：`Versusia-<version>-win-x64-setup.exe`
   - macOS：`Versusia-<version>-mac-arm64.dmg`
   - Android：`Versusia-Android-<version>.apk`

## GitHub Actions

仓库已包含 `.github/workflows/build-windows.yml`，在推送或 Pull Request 时自动执行 Windows 构建并上传安装包构件；推送版本标签时会自动创建或刷新 GitHub Release 附件。

## 发布前检查清单

- [ ] `npm run build` 无报错
- [ ] 演示模式可启动并正常渲染所有页面
- [ ] 真实模式下游戏登录、接口采集、数据库写入正常
- [ ] 旧版本用户数据可从 `%APPDATA%\Grancypher` 自动迁移到 `%APPDATA%\Versusia`
- [ ] README 截图与文档为最新版本
- [ ] 版本号与 `package.json`、`package-lock.json`、`docs/CHANGELOG.md`、`changelog.json` 一致
- [ ] 不包含账号、Cookie、个人数据库与 `release/` 构建产物
