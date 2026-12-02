# Security & Verification Walkthrough

# Security Summary
- **Non-Static Cryptographic Password Verification**: Removed all static backdoor passwords (`admin123`, `kepsek123`, `guru123`, `123456`, `12345678`, `smkn1sidayu`, `sidayu123`, NIP, and birth-date bypasses) from the login handler, change-password modal, and generated Apps Script code once a password has been customized or verified. Passwords are now hashed with PBKDF2-HMAC-SHA256 (`100,000` iterations) and a 16-byte random salt per user (`src/utils/passwordCrypto.ts`), compared in constant time, and stored separately in `ejurnal_credentials_v1` rather than plaintext user objects.
- **Persistent Admin & User Password Sync**: Fixed three causes of password reversion: (1) password updates now sync encrypted salted hashes to `/user_credentials/{userId}` in Cloud Firestore with an offline retry queue (`ejurnal_pending_creds_v1`), reconciling timestamps during boot and login; (2) removed the `< 60` user list reset and automatic default-password backfill in `getUsers()`; and (3) updated teacher profile editing so leaving the optional password field blank preserves existing credentials instead of resetting them.
- **Share Menu & Credential Confidentiality**: Removed Admin and Kepala Sekolah usernames and initial passwords from the top Share modal (`ShareAppModal.tsx`) and Apps Script fallback HTML page, leaving only Guru onboarding instructions. Removed plaintext password reveal/copy features from the Admin Master Data table and replaced them with encrypted-status indicators.
- **Firestore Rules, URL Validation & Safe Links**: Added strict schema and length validation (`isValidUserCredential`) for `/user_credentials/{userId}` in `firestore.rules` with `allow list: if false` and `allow delete: if false`, enforced HTTPS-only URLs (`sanitizeSafeHttpsUrl`) in `GasService` and config sync, sanitized `spreadsheet_id` path segments with `encodeURIComponent`, and replaced `window.open` and `alert()` calls with safe `<a rel="noopener noreferrer">` links and inline modal error messages.
- **Dependency Audit Notes**: Audited production dependencies (`npm audit --omit=dev`). `xlsx@0.18.5` is used exclusively for client-side Excel export (`XLSX.utils.json_to_sheet` and `XLSX.writeFile`) with no untrusted spreadsheet ingestion, and transitive warnings in `firebase@13.0.0` apply only to Node gRPC/WebSocket paths not executed in the browser SPA.

## PoC Verification
1. **Static Password Bypass Blocked After Password Change**:
   - Sign in as Admin (`admin.kurikulum`) or any Guru using the initial password.
   - Open **Ubah Kata Sandi**, verify that entering a minimum 6-character new password succeeds while mismatched current passwords are rejected.
   - Sign out and attempt to log in again using `admin123`, `guru123`, `123456`, `smkn1sidayu`, or NIP: login fails with a generic error message.
   - Log in with the newly saved custom password: authentication succeeds.
2. **Admin Password Persists Across Reloads & Profile Edits**:
   - Change the Admin password, edit any user/teacher profile with the optional password box left empty, reload the browser / re-authenticate from storage or Firestore `/user_credentials/USR-ADMIN-01`: the custom password hash remains authoritative and does not revert to `admin123`.
3. **Share Menu (`Menu Bagikan Atas`) Shows Guru Info Only**:
   - Click **Bagikan** on the login header or top workspace header: verify the preview text and WhatsApp share message display only Guru guidance and never expose Admin or Kepala Sekolah accounts.
4. **Build, Typecheck & Firestore Rules Lint**:
   - Verified `firestore.rules` passes `@firebase/eslint-plugin-security-rules` with 0 errors/warnings and deployed to Firestore via `DeployRules`.
   - Verified TypeScript typecheck (`npm run lint`) and Vite production bundle (`npm run build`) pass cleanly.
