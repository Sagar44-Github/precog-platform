# The Android app

A small native app (Kotlin, about 400 lines) around the web app's phone screens. It adds what a web page cannot do on a
classroom Wi-Fi without https:

- **Notifications while it is closed.** It asks the laptop every three seconds and announces break-ins, forecasts and
  high-risk alerts. No Google account, Firebase or internet needed. A tap opens the right screen.
- **The fingerprint** (or face, or screen lock) before a response is confirmed, after the slide.
- **Play the defender on the phone.** The laptop attacks in the Live console, the **Defend** tab answers.

## Install it

1. On GitHub: **Actions → Android app →** the newest run **→ Artifacts → precog-soc-apk**. Unzip it and copy
   `app-debug.apk` to the phone.
2. Open the file on the phone and allow the installation. It is signed with a test key, so Android warns about it.

## Use it

1. On the laptop, start the server so that the phone can reach it:

   ```powershell
   .venv\Scripts\python.exe lead-core\backend\run_app.py --phone
   ```

   It prints the address to type into the phone. Windows may ask once whether Python may use the network: allow it for
   private networks.
2. Connect both to the same Wi-Fi, open the app, type the address, sign in.
3. For laptop against phone: sign in on both with the **same account**, start a session in the **Live console** (Sandbox:
   you attack on the laptop; Auto-adversary: the attacker moves by itself), then open **Defend** on the phone.

Some school networks do not let devices talk to each other. A hotspot opened on the phone or the laptop always works.

## How it is built

| File | Does |
|---|---|
| `MainActivity.kt` | asks for the laptop's address, shows the web app, offers the fingerprint to pages of that one server |
| `Fingerprint.kt` | the system's own fingerprint, face or screen-lock question |
| `WatchService.kt` | asks `GET /api/x/mobile/news` while the app is closed and shows notifications |
| `Notices.kt` | what was shown already, and which pages a notification may open |
| `ServerAddress.kt` | checks a typed address; without https only private (home, classroom) addresses are allowed |

What counts as news and how it is worded is decided on the laptop, in `lead-core/backend/addons/mobile_news.py`.
`web/src/areas/mobile/nativeApp.js` is the web side of the fingerprint.

`.github/workflows/android.yml` tests, checks (lint) and builds it on every change here. To build it on a computer: open
this folder in Android Studio, or with JDK 17, the Android SDK and Gradle 8.9: `gradle assembleDebug`.

## Limits

- Android keeps a permanent notification line while the app watches. That is Android's rule for this kind of work, and
  Android 15 ends it after six hours a day.
- Over plain http others on the same Wi-Fi could read the traffic, the password included. Use a demo account, or https.
- The fingerprint is a check on the phone. The server does not know about it: it still checks the signed-in account, the
  one-time confirmation token and its time limit, as for the web app.
