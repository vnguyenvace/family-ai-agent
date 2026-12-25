import { Redirect } from 'expo-router';

/**
 * familyagent://auth-callback: where Google sign-in returns. The sign-in sheet picks the result
 * up itself (lib/social-sign-in.ts); if iOS opens the app with the link anyway, carry on.
 */
export default function AuthCallback() {
  return <Redirect href="/" />;
}
