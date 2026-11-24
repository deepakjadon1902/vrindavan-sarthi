export interface AndroidOAuthConfig {
  enabled: boolean;
  callbackUrl: string | null;
  hostname: string | null;
  path: string | null;
  reason: 'not_android' | 'callback_not_configured' | 'app_link_not_verified' | null;
}

const configError = (reason: string) =>
  new Error(`Invalid Android OAuth App Link configuration: ${reason}`);

const hasUnsafeUrlCharacters = (value: string) =>
  value.includes('\\') || Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x20 || code === 0x7f;
  });

const isDnsHostname = (hostname: string) => {
  if (!hostname || hostname.length > 253 || hostname.endsWith('.') || hostname.includes(':')) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname === 'localhost' || hostname.endsWith('.localhost')) return false;
  return hostname.split('.').every((label) =>
    label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  );
};

/** Validate the one exact HTTPS callback URL shared with the backend allowlist. */
export const parseAndroidOAuthCallbackUrl = (value?: string): URL | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (value !== value.trim() || hasUnsafeUrlCharacters(value) || value.includes('%') || value.includes('?') || value.includes('#')) {
    throw configError('callback URL must be a clean HTTPS URL without query or fragment data.');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw configError('callback URL is malformed.');
  }

  const authority = value.match(/^https:\/\/([^/]+)\//i)?.[1] || '';
  if (
    url.protocol !== 'https:' ||
    !isDnsHostname(url.hostname.toLowerCase()) ||
    url.username ||
    url.password ||
    url.port ||
    authority.includes('@') ||
    authority.includes(':') ||
    url.search ||
    url.hash ||
    url.pathname === '/' ||
    !url.pathname.startsWith('/') ||
    url.pathname.includes('%') ||
    url.pathname.includes('//') ||
    url.pathname.split('/').some((segment) => segment === '.' || segment === '..')
  ) {
    throw configError('callback URL must use an HTTPS DNS host, exact path, and no credentials or port.');
  }

  return url;
};

export const resolveAndroidOAuthConfig = (
  mode: string,
  callbackUrlValue?: string,
  appLinkVerifiedValue?: string | boolean
): AndroidOAuthConfig => {
  if (mode !== 'android') {
    return { enabled: false, callbackUrl: null, hostname: null, path: null, reason: 'not_android' };
  }

  const callback = parseAndroidOAuthCallbackUrl(callbackUrlValue);
  const verified = appLinkVerifiedValue === true || appLinkVerifiedValue === 'true';
  if (verified && !callback) throw configError('callback URL is required when App Link verification is enabled.');
  if (!callback) {
    return { enabled: false, callbackUrl: null, hostname: null, path: null, reason: 'callback_not_configured' };
  }
  if (!verified) {
    return {
      enabled: false,
      callbackUrl: callback.toString(),
      hostname: callback.hostname.toLowerCase(),
      path: callback.pathname,
      reason: 'app_link_not_verified',
    };
  }

  return {
    enabled: true,
    callbackUrl: callback.toString(),
    hostname: callback.hostname.toLowerCase(),
    path: callback.pathname,
    reason: null,
  };
};
