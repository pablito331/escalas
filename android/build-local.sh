#!/bin/bash
set -e
export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/tools/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/tools/android-sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
cd "$(dirname "$0")"
BT="$ANDROID_HOME/build-tools/34.0.0"; JAR="$ANDROID_HOME/platforms/android-34/android.jar"
# Baixa libs (Credential Manager/Google ID/Play Services) se faltarem
mkdir -p libs
G=https://dl.google.com/dl/android/maven2; M=https://repo.maven.apache.org/maven2
dl(){ [ -f "libs/$2" ] || curl -sfL -o "libs/$2" "$1"; }
dl $G/androidx/credentials/credentials/1.3.0/credentials-1.3.0.aar credentials.aar
dl $G/androidx/credentials/credentials-play-services-auth/1.3.0/credentials-play-services-auth-1.3.0.aar credentials-psa.aar
dl $G/com/google/android/libraries/identity/googleid/googleid/1.1.1/googleid-1.1.1.aar googleid.aar
dl $G/com/google/android/gms/play-services-auth/21.2.0/play-services-auth-21.2.0.aar ps-auth.aar
dl $G/com/google/android/gms/play-services-fido/21.0.0/play-services-fido-21.0.0.aar ps-fido.aar
dl $G/com/google/android/gms/play-services-base/18.5.0/play-services-base-18.5.0.aar ps-base.aar
dl $G/com/google/android/gms/play-services-basement/18.4.0/play-services-basement-18.4.0.aar ps-basement.aar
dl $G/com/google/android/gms/play-services-tasks/18.2.0/play-services-tasks-18.2.0.aar ps-tasks.aar
dl $G/androidx/annotation/annotation/1.8.2/annotation-1.8.2.jar annotation.jar
dl $M/org/jetbrains/kotlin/kotlin-stdlib/1.9.24/kotlin-stdlib-1.9.24.jar kotlin-stdlib.jar
dl $M/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.7.3/kotlinx-coroutines-core-jvm-1.7.3.jar coroutines.jar
dl $M/org/jetbrains/annotations/13.0/annotations-13.0.jar jetbrains-annotations.jar
dl $M/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.jar listenablefuture.jar
rm -rf build && mkdir -p build/classes build/dex build/aar build/gen
# Extrai AARs (Credential Manager + Google ID + Play Services)
for a in libs/*.aar; do n=$(basename "$a" .aar); mkdir -p "build/aar/$n"; (cd "build/aar/$n" && unzip -qo "../../../$a"); done
# Compila recursos do app + das libs
"$BT/aapt2" compile --dir app/src/main/res -o build/res-app.zip
RES="build/res-app.zip"
for d in build/aar/*/res; do [ -d "$d" ] && { n=$(basename $(dirname $d)); "$BT/aapt2" compile --dir "$d" -o "build/res-$n.zip"; RES="$RES build/res-$n.zip"; }; done
sed 's|<manifest |<manifest package="br.pablo.escalas" |' app/src/main/AndroidManifest.xml > build/AndroidManifest.xml
"$BT/aapt2" link -o build/unsigned.apk -I "$JAR" --manifest build/AndroidManifest.xml \
  --version-code 6 --version-name 1.4.1 --min-sdk-version 26 --target-sdk-version 34 \
  --java build/gen --extra-packages androidx.credentials:androidx.credentials.play.services.auth:com.google.android.libraries.identity.googleid:com.google.android.gms.auth.api:com.google.android.gms.base:com.google.android.gms.common:com.google.android.gms.fido:com.google.android.gms.tasks \
  $RES
CP="$JAR"; for j in build/aar/*/classes.jar libs/*.jar; do CP="$CP:$j"; done
javac -encoding UTF-8 -source 17 -target 17 -cp "$CP" -d build/classes $(find app/src/main/java build/gen -name '*.java')
# Dex: app + libs (multidex nativo minSdk 26)
(cd build/classes && zip -qr ../app-classes.jar .)
INPUTS="build/app-classes.jar"; for j in build/aar/*/classes.jar libs/*.jar; do INPUTS="$INPUTS $j"; done
"$BT/d8" --lib "$JAR" --min-api 26 --output build/dex $INPUTS
# dex na raiz do apk
cd build && for f in dex/*.dex; do cp "$f" "$(basename $f)"; zip -q unsigned.apk "$(basename $f)"; rm "$(basename $f)"; done && cd ..
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk
[ -f escalas.keystore ] || keytool -genkeypair -keystore escalas.keystore -alias escalas -keyalg RSA -keysize 2048 -validity 10000 -storepass escalas123 -keypass escalas123 -dname "CN=Pablo, O=Escalas, C=BR"
"$BT/apksigner" sign --ks escalas.keystore --ks-pass pass:escalas123 --key-pass pass:escalas123 --out escalas.apk build/aligned.apk
"$BT/apksigner" verify --print-certs escalas.apk | head -3
"$BT/aapt2" dump badging escalas.apk | head -5
