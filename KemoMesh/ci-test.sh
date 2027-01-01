#!/bin/bash
# Usage: ci-test.sh <test classes, separated by commas>
# Installs the app on the running virtual phone, runs those tests, and collects screenshots and logs.
adb install -r -g app/build/outputs/apk/debug/app-debug.apk
adb install -r -g app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c
# the virtual phone's own home screen sometimes hangs, and its warning would cover the app
adb shell settings put global hide_error_dialogs 1
# the log and the pictures are saved while the tests run, so they are there even when the virtual phone itself stops
mkdir -p shots
adb logcat -s buzz:V buzz-screen:V AndroidRuntime:E TestRunner:V chromium:I DEBUG:V lmkd:I lowmemorykiller:V > device.log &
log=$!
(while sleep 15; do timeout 12 adb pull /sdcard/Android/data/app.kemo.mesh/files/shots/. shots > /dev/null 2>&1; done) &
pics=$!
timeout 900 adb shell am instrument -w -r -e class "$1" app.kemo.mesh.test/androidx.test.runner.AndroidJUnitRunner | tee test.log
kill $log $pics
# the virtual phone itself sometimes stops on these servers, whatever app runs on it. Only then the tests may run again; a failed test or a crashed app never gets a second try
rm -f died; timeout 15 adb shell true || touch died
timeout 60 adb pull /sdcard/Android/data/app.kemo.mesh/files/shots/. shots || true
grep -E "^OK \(" test.log
