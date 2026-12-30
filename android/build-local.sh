#!/bin/bash
set -e
export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/tools/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/tools/android-sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
cd "$(dirname "$0")"
BT="$ANDROID_HOME/build-tools/34.0.0"; JAR="$ANDROID_HOME/platforms/android-34/android.jar"
rm -rf build && mkdir -p build/classes build/dex
"$BT/aapt2" compile --dir app/src/main/res -o build/res.zip
sed 's|<manifest |<manifest package="br.pablo.escalas" |' app/src/main/AndroidManifest.xml > build/AndroidManifest.xml
"$BT/aapt2" link -o build/unsigned.apk -I "$JAR" --manifest build/AndroidManifest.xml --version-code 2 --version-name 1.1 --min-sdk-version 26 --target-sdk-version 34 build/res.zip
javac -encoding UTF-8 -source 17 -target 17 -cp "$JAR" -d build/classes $(find app/src/main/java -name '*.java')
"$BT/d8" --lib "$JAR" --min-api 26 --output build/dex build/classes/br/pablo/escalas/*.class
cp build/dex/classes.dex build/classes.dex
(cd build && zip -q unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk
[ -f escalas.keystore ] || keytool -genkeypair -keystore escalas.keystore -alias escalas -keyalg RSA -keysize 2048 -validity 10000 -storepass escalas123 -keypass escalas123 -dname "CN=Pablo, O=Escalas, C=BR"
"$BT/apksigner" sign --ks escalas.keystore --ks-pass pass:escalas123 --key-pass pass:escalas123 --out escalas.apk build/aligned.apk
"$BT/apksigner" verify escalas.apk
"$BT/aapt2" dump badging escalas.apk | head -5
