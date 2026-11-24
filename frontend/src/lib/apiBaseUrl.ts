const APPROVED_ANDROID_API_HOST = 'vrindavan-sarthi-gla3.onrender.com';
const APPROVED_ANDROID_API_PATH = '/api';

const androidConfigurationError = (reason: string): Error =>
  new Error(`Invalid Android production API configuration: ${reason}`);

/**
 * Resolve the API base URL used by both the Axios client and native OAuth.
 * Android builds fail closed; web builds retain their existing /api fallback.
 */
export const resolveApiBaseUrl = (mode: string, configuredValue?: string): string => {
  if (mode !== 'android') return configuredValue || '/api';

  const configuredUrl = typeof configuredValue === 'string' ? configuredValue.trim() : '';
  if (!configuredUrl) {
    throw androidConfigurationError('VITE_API_BASE_URL is required.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(configuredUrl);
  } catch {
    throw androidConfigurationError('VITE_API_BASE_URL must be an absolute HTTPS URL.');
  }

  if (parsedUrl.protocol !== 'https:') {
    throw androidConfigurationError('VITE_API_BASE_URL must use HTTPS.');
  }

  if (parsedUrl.hostname.toLowerCase() !== APPROVED_ANDROID_API_HOST) {
    throw androidConfigurationError(`VITE_API_BASE_URL must use the approved host ${APPROVED_ANDROID_API_HOST}.`);
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw androidConfigurationError('Credentials are not allowed in VITE_API_BASE_URL.');
  }

  if (parsedUrl.port) {
    throw androidConfigurationError('A non-default port is not allowed in VITE_API_BASE_URL.');
  }

  if (parsedUrl.search || parsedUrl.hash) {
    throw androidConfigurationError('Query strings and fragments are not allowed in VITE_API_BASE_URL.');
  }

  const normalizedPath = parsedUrl.pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath !== APPROVED_ANDROID_API_PATH) {
    throw androidConfigurationError(`VITE_API_BASE_URL must end with ${APPROVED_ANDROID_API_PATH}.`);
  }

  return `${parsedUrl.origin}${APPROVED_ANDROID_API_PATH}`;
};
