# Firebase Cloud Messaging (FCM) setup

Firestore remains the source of truth for in-app notifications. FCM is used only for browser push delivery.

## Firebase project preparation

1. Open Firebase project `attendance-system-eb7d1`.
2. In Project settings > Cloud Messaging, open Web Push certificates and generate a key pair if one does not already exist.
3. Copy only the **public key** into `shared/fcm-config.js`, replacing `REPLACE_WITH_FIREBASE_WEB_PUSH_PUBLIC_KEY`. The public key is intended for browser code. Never put the private key in GitHub or the web app.
4. In the matching Google Cloud project, enable the Firebase Cloud Messaging API (HTTP v1) and the FCM Registration API if the console requests it.
5. Grant the Apps Script deployment owner the **Firebase Cloud Messaging API Admin** role on this Firebase project.

## Apps Script authorization

The sender obtains a short-lived OAuth token with `ScriptApp.getOAuthToken()`; it does not use an API key or service-account private key.

In the Apps Script editor for `PushSender-production`:

1. Open Project Settings and enable display of the `appsscript.json` manifest if it is hidden.
2. Preserve all existing manifest settings and OAuth scopes.
3. Add this scope to the existing `oauthScopes` array:
   `https://www.googleapis.com/auth/firebase.messaging`
4. If the manifest declares scopes explicitly, keep `https://www.googleapis.com/auth/script.external_request` as well.
5. Save the manifest and run `authorizeFcmSender()` from the Apps Script editor once as the deployment owner to approve the new permission. The read-only web diagnostic confirms only that an OAuth token can be obtained; it does not send a push or prove FCM IAM permission.

The web app must execute as the deployment owner for the OAuth token to represent the authorized sender. Do not change the deployment URL or access permissions.

## Firestore token storage

Each signed-in user writes only their own device token to:
`students/{uid}/pushTokens/{installationId}`.

The updated Firestore rules restrict token writes to that user and permit administrators to read tokens for verified dispatch. Do not broaden access to the entire collection.

## iPhone and iPad

Web Push on iOS/iPadOS requires version 16.4 or later and the web app must be added to the Home Screen. Notification permission must be requested from a direct user action. The app manifest already uses `display: standalone`.

## Safety

- Firestore in-app notifications remain unchanged.
- The sender still requires `PUSH_SENDING_ENABLED === "true"`.
- The separate `PUSH_ALL_RECIPIENTS_ENABLED` lock remains unchanged.
- The browser UI remains restricted to the administrator's own test recipient.
- Diagnostics are read-only and do not send notifications.
- Existing OneSignal Script Properties are not read or modified by this FCM implementation.
