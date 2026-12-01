@echo off
REM S6：Android debug APK 构建脚本（需已安装 Android SDK / JDK；本脚本仅构建，不含真机安装）
REM 用法：app\scripts\build-apk.bat
setlocal
cd /d "%~dp0..\frontend"

echo [1/4] 构建 Web 产物（npm run build）
call npm run build
if errorlevel 1 goto :fail

echo [2/4] 同步 Web 产物到 Android 工程（npx cap sync android）
call npx cap sync android
if errorlevel 1 goto :fail

echo [3/4] 构建 debug APK（gradlew assembleDebug）
cd /d "%~dp0..\frontend\android"
call gradlew.bat assembleDebug
if errorlevel 1 goto :fail

echo [4/4] 输出
echo.
echo APK 输出路径：app\frontend\android\app\build\outputs\apk\debug\app-debug.apk
echo 安装：adb install -r app-debug.apk（或拷贝到手机手动安装，需允许未知来源）
exit /b 0

:fail
echo.
echo 构建失败：请确认已安装 Android SDK / Android Studio，并配置 ANDROID_HOME，或改用 Android Studio 打开 app\frontend\android 直接 Build。
exit /b 1
