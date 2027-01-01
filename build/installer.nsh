!macro customInstall
  ; 游戏资源缓存需要写入安装目录下的 game-cache；安装时提前创建并授予所有本地用户修改权限。
  Delete "$INSTDIR\维萨西娅.exe"
  CreateDirectory "$INSTDIR\game-cache"
  nsExec::ExecToLog 'icacls "$INSTDIR\game-cache" /grant *S-1-5-32-545:(OI)(CI)M /T /Q'
!macroend
