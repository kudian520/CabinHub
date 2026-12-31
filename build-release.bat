@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PLATFORM=%~1"
if "%PLATFORM%"=="" set "PLATFORM=android-tv"
set "PROJ=platform\%PLATFORM%"
if not exist "%PROJ%\build.gradle" set "PROJ=platform\android-%PLATFORM%"

echo [CabinHub] 同步版本号...
set "VERSION_NAME="
set "VERSION_CODE="
for /f "tokens=1,2" %%v in ('node scripts\version-sync.mjs') do (
    set "VERSION_NAME=%%v"
    set "VERSION_CODE=%%w"
)
if "%VERSION_NAME%"=="" goto :fail
set "VERSION_ARGS=-PCABINHUB_VERSION_NAME=%VERSION_NAME% -PCABINHUB_VERSION_CODE=%VERSION_CODE%"
echo [CabinHub] 版本号: v%VERSION_NAME% (versionCode %VERSION_CODE%)

echo [CabinHub] 同步 Web 资源到 %PLATFORM% 原生壳...
node "%PROJ%\sync-assets.mjs"
if errorlevel 1 goto :fail

echo [CabinHub] 构建 %PLATFORM% release 包...
pushd "%PROJ%"
set "GRADLE_BIN=%USERPROFILE%\.gradle\wrapper\dists\gradle-8.11.1-bin\manual\gradle-8.11.1\bin\gradle.bat"
if exist "%GRADLE_BIN%" (
    call "%GRADLE_BIN%" publishRelease %VERSION_ARGS%
) else (
    call gradlew.bat publishRelease %VERSION_ARGS%
)
set "BUILD_RC=%errorlevel%"
popd
if not "%BUILD_RC%"=="0" goto :fail

for %%F in ("CabinHub-*-release-*.apk") do echo [CabinHub] 正式包: %%~nxF
exit /b 0

:fail
echo [CabinHub] 打包失败，请查看上方 Gradle 输出
exit /b 1
