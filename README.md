# Expense Tracker

A private, offline-first expense tracker for Android, built with Expo and React Native. It reads
bank and credit-card transaction alerts from **SMS** and **Gmail** and turns them into
transactions. Everything is stored **only on your phone** (SQLite). There's no server and no account.

## Features

- **Automatic capture**
  - SMS: reads incoming bank SMS live while the app is open, catches up on every launch, and can sync in the background (Android only).
  - Gmail: optional, read-only access.
- **Parser for Indian banks and cards**: HDFC, ICICI, SBI, Axis, Kotak, Yes, IDFC, IndusInd, PNB, BoB, Amex, OneCard and more. It picks up the amount, debit or credit, account or card number, merchant or UPI ID, payment mode, the available balance or limit, and a category guess. It skips OTPs, promos, payment requests, bill reminders and declined transactions.
- **De-duplication**: the same SMS is never added twice. The same payment seen in both SMS and email (or added manually first) is recorded once. Deleted imports don't come back.
- **Transactions**: add, edit and delete. Each one has an amount, debit or credit, account, category, payment mode, merchant, remark, date and time, and an "exclude from totals" switch (for self-transfers and card bill payments). You can search and filter by account, type, category and month.
- **Multiple accounts**: bank accounts, credit cards, cash and wallets. Accounts are auto-created from SMS. An account can hold several numbers (for example, account number plus debit card). You can merge duplicate accounts.
- **Combined or per-account view** on the dashboard: monthly spend, income and net, a category breakdown, a 6-month trend, total bank balance, card dues and EMI outgo.
- **Credit cards**: outstanding amount, spend in the current billing cycle, available limit (also taken from bank SMS) and the next due date.
- **EMIs**: loans and no-cost EMIs. Shows progress, next due date, overdue state, amount still to pay and principal outstanding. "Mark paid" records a payment, and EMI debits from SMS are auto-linked when the amount matches.
- **Encrypted backup**: export and import with a password (PBKDF2-SHA256 at 150k iterations, then AES-256-GCM). Import can merge with or replace what's on the phone. CSV export for spreadsheets.
- **Light, dark or system theme.**
- **Custom categories**, of kind expense, income or transfer. Transfer categories are not counted in totals.

## Run it

SMS reading needs native code, so the app runs as a **development build**, not in Expo Go.

### Option A: cloud build (no Android Studio needed)

```bash
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android   # installable APK
```

Install the APK on your phone and open it. Then go to **Settings → Allow SMS access**.

For day-to-day development, build `--profile development` once, then run `npm start` and open
the project from the dev-client app on your phone.

### Option B: local build

Install Android Studio (SDK and JDK 17+) and connect a phone with USB debugging on. Then:

```bash
npm install
npm run android        # = npx expo run:android
```

## Gmail setup (optional)

1. Go to [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API**.
2. In the OAuth consent screen, choose External, add the scope `.../auth/gmail.readonly`, and add yourself as a **test user**.
3. Under Credentials, create two OAuth clients:
   - **Android**: package `com.expensetracker.app` plus the SHA-1 of your signing key. For EAS builds, get it with `npx eas-cli credentials`. For local debug builds, use `cd android && ./gradlew signingReport`.
   - **Web application**: copy its client ID into `GOOGLE_WEB_CLIENT_ID` in [src/config.ts](src/config.ts).
4. Rebuild the app. Then go to **Settings → Connect Gmail**.

If your bank's emails are missed, adjust `GMAIL_QUERY` in `src/config.ts`.

## Notes and limits

- **iOS cannot read SMS.** Apple doesn't allow it. On iPhone, use Gmail import or manual entry.
- **Google Play** restricts the SMS permission to default SMS apps. This app is meant for
  personal sideloading (APK). Publishing it on the Play Store would require removing SMS reading.
- **Background sync** is scheduled by Android: at least 30 minutes apart, and less often with battery saver on. Live capture works whenever the app is running.
- **Parsing is heuristic.** If a bank's format isn't recognised, add a sample to
  `scripts/test-parser.mjs`, adjust `src/services/parser.ts`, and run `npm run test:parser`.
- **Losing the backup password means losing the backup.** There is no recovery.

## Project layout

```
src/app/            screens (Expo Router): tabs = Home, Transactions, Accounts, EMIs, Settings
src/db/database.ts  SQLite schema, migrations, queries, backup dump/restore
src/services/       parser, ingest (matching + de-dup), smsSync, gmailSync, backup (crypto), background task
src/components/     UI kit, charts, rows, pickers
modules/sms-reader/ local native Expo module (Kotlin): reads SMS inbox + live SMS broadcast
scripts/            parser test cases
```
