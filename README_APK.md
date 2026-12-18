# Сборка Android APK «Технолог ЦЕХ» (без установки Android Studio)

Этот архив содержит готовую конфигурацию Capacitor + GitHub Actions, которая автоматически собирает установочный `.apk` в облаке GitHub за 2–3 минуты.

## Как получить готовый `.apk` за 4 шага
1. Создай новый репозиторий на GitHub (можно приватный) и загрузи туда все файлы из этого архива (включая скрытую папку `.github/workflows/build-apk.yml`).
2. Открой вкладку **Actions** в репозитории и дождись зелёной галочки у задачи **Build Android APK (Технолог ЦЕХ)** (или запусти её вручную кнопкой **Run workflow**).
3. Внутри завершённой задачи пролистай вниз до блока **Artifacts** и скачай `tehnolog-ceh-debug-apk`.
4. Распакуй `app-debug.apk` на Android-смартфоне и установи (разрешив установку из неизвестных источников).

## Локальная сборка (если установлен Android Studio)
```bash
npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
Готовый файл появится в `android/app/build/outputs/apk/debug/app-debug.apk`.
