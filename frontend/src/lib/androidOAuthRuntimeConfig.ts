import { resolveAndroidOAuthConfig } from '@/lib/androidOAuthConfig';

export const ANDROID_OAUTH_CONFIG = resolveAndroidOAuthConfig(
  import.meta.env.MODE,
  import.meta.env.VITE_ANDROID_OAUTH_CALLBACK_URL,
  import.meta.env.VITE_ANDROID_OAUTH_APP_LINK_VERIFIED
);
