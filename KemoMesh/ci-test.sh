#!/bin/bash
# Installs the app on the running virtual phone, runs every test, and collects screenshots and logs.
adb install -r -g app/build/outputs/apk/debug/app-debug.apk
adb install -r -g app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c
timeout 900 adb shell am instrument -w -r app.kemo.mesh.test/androidx.test.runner.AndroidJUnitRunner | tee test.log
adb logcat -d -s MediaPlayer:V MediaPlayerNative:V NuPlayerDecoder:V MediaCodec:W VideoView:V buzz:V buzz-screen:V AndroidRuntime:E TestRunner:V > device.log
mkdir -p shots && adb pull /sdcard/Android/data/app.kemo.mesh/files/shots/. shots || true
grep -E "^OK \(" test.log || { grep -iE "video|MediaPlayer|MediaCodec|NuPlayer" device.log | tail -60; false; }
