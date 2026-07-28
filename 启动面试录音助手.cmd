@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo 正在安装客户端依赖...
  call npm.cmd install
)
call npm.cmd start

