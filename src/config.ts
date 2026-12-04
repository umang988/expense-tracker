/**
 * Gmail import setup (optional). See README "Gmail setup".
 * Paste the *Web application* OAuth client ID from Google Cloud Console here.
 * You must ALSO create an *Android* OAuth client in the same project with this app's
 * package name and your signing certificate SHA-1, or sign-in fails with DEVELOPER_ERROR.
 */
export const GOOGLE_WEB_CLIENT_ID = '810141694585-pvksvtkngjdekmkt6oetjj2sf98g2o5t.apps.googleusercontent.com';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/** Gmail search used to find transaction alerts. Tweak if your bank's emails are missed. */
export const GMAIL_QUERY =
  '(debited OR credited OR spent OR "transaction alert" OR "txn" OR "payment received" OR withdrawn OR "has been used") -category:promotions -category:social';
