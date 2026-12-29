const crypto = require('node:crypto');
const net = require('node:net');
const express = require('express');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');

const User = require('../models/User');
const OAuthTransaction = require('../models/OAuthTransaction');
const { protect } = require('../middleware/auth');
const { serializeSelfUser } = require('../utils/userSerialization');
const { createMongooseOAuthTransactionStore } = require('../utils/googleOAuthV2Store');
const {
  CLEANUP_RETENTION_MS,
  HANDOFF_TTL_MS,
  PROCESSING_LEASE_MS,
  TRANSACTION_TTL_MS,
  callbackFragmentUrl,
  constantTimeStringEqual,
  isClientTransactionId,
  isPkceChallenge,
  isPkceVerifier,
  normalizeInternalRedirectPath,
  pkceChallengeFromVerifier,
  randomBase64Url,
  sha256Hex,
} = require('../utils/googleOAuthV2Crypto');

const GOOGLE_CALLBACK_PATH = '/api/auth/google/v2/callback';
const WEB_CALLBACK_PATH = '/auth/google/callback';
const PUBLIC_WEB_ORIGINS = Object.freeze([
  'https://www.vrindavansarthi.in',
  'https://www.vrindavansarthi.com',
]);
const COMMON_PUBLIC_WEB_ORIGIN = 'https://www.vrindavansarthi.com';
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HANDOFF_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CLIENT_CALLBACK_URL_PARAMS = [
  'callback_url', 'callbackUrl', 'client_callback_url', 'clientCallbackUrl',
  'redirect_url', 'redirect_uri',
];

const parseFixedHttpsUrl = (value, expectedPath, options = {}) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error('OAuth V2 configuration unavailable');
  const url = new URL(value);
  const hostname = url.hostname.toLowerCase();
  const loopbackHost = hostname === 'localhost' || hostname.endsWith('.localhost') ||
    hostname === '[::1]' || hostname === '::1' || hostname === '0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname);
  const allowLocalHttp = options.allowLocalHttp === true &&
    url.protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  if (
    (url.protocol !== 'https:' && !allowLocalHttp) ||
    !url.hostname ||
    (loopbackHost && !allowLocalHttp) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== expectedPath
  ) {
    throw new Error('OAuth V2 configuration unavailable');
  }
  return url.toString();
};

const parseOriginUrl = (value, { allowLocalHttp = false } = {}) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (
      (url.protocol !== 'https:' && !(allowLocalHttp && url.protocol === 'http:' && isLocalHost)) ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.port && !(allowLocalHttp && isLocalHost) ||
      (url.pathname !== '/' && url.pathname !== '') ||
      url.search ||
      url.hash
    ) return null;
    return url.origin;
  } catch {
    return null;
  }
};

const hasAllowedWebOrigin = (config, origin) => {
  if (!origin) return false;
  const allowlist = config?.webOriginAllowlist;
  return allowlist instanceof Set ? allowlist.has(origin) : Array.isArray(allowlist) && allowlist.includes(origin);
};

const resolveWebsiteOrigin = (value, config) => {
  const candidate = typeof value === 'string' && value.trim()
    ? parseOriginUrl(value, { allowLocalHttp: config?.allowLocalHttp === true })
    : config?.frontendOrigin;
  return hasAllowedWebOrigin(config, candidate) ? candidate : null;
};

const websiteCallbackUrl = (origin) => new URL(WEB_CALLBACK_PATH, `${origin}/`).toString();

const parseAndroidCallbackUrl = (value) => {
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.includes('?') || value.includes('#')) return null;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const loopbackHost = hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname === '[::1]' || hostname === '::1' || hostname === '0.0.0.0' ||
      /^127(?:\.\d{1,3}){3}$/.test(hostname);
    const validDnsHostname = hostname.length <= 253 && hostname.includes('.') && !hostname.endsWith('.') &&
      hostname.split('.').every((label) => label.length > 0 && label.length <= 63 &&
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
    if (
      url.protocol !== 'https:' ||
      !validDnsHostname ||
      net.isIP(hostname.replace(/^\[|\]$/g, '')) !== 0 ||
      loopbackHost ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      url.pathname === '/' ||
      /%(?:2f|5c)/i.test(url.pathname)
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
};

const expectedCallbackUrl = (client, config) => {
  if (client === 'web') return config.webCallbackUrl;
  if (client === 'android') return config.androidCallbackUrl || null;
  return null;
};

const readGoogleOAuthV2Config = (env = process.env) => {
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) throw new Error('OAuth V2 configuration unavailable');
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  const allowLocalHttp = (nodeEnv === 'development' || nodeEnv === 'test') &&
    String(env.OAUTH_V2_ALLOW_LOCAL_HTTP || '').trim().toLowerCase() === 'true';

  const googleCallbackUri = parseFixedHttpsUrl(env.GOOGLE_OAUTH_V2_CALLBACK_URI, GOOGLE_CALLBACK_PATH, { allowLocalHttp });
  const webCallbackUrl = parseFixedHttpsUrl(env.GOOGLE_OAUTH_V2_WEB_CALLBACK_URL, WEB_CALLBACK_PATH, { allowLocalHttp });
  const callbackOrigin = new URL(webCallbackUrl).origin;
  const frontendOrigin = String(env.FRONTEND_BASE_URL || '').trim()
    ? parseOriginUrl(env.FRONTEND_BASE_URL, { allowLocalHttp })
    : callbackOrigin;
  if (!frontendOrigin) throw new Error('OAuth V2 configuration unavailable');

  if (nodeEnv === 'production' && (
    new URL(googleCallbackUri).origin !== COMMON_PUBLIC_WEB_ORIGIN ||
    callbackOrigin !== COMMON_PUBLIC_WEB_ORIGIN ||
    frontendOrigin !== COMMON_PUBLIC_WEB_ORIGIN
  )) {
    throw new Error('Production OAuth V2 must use www.vrindavansarthi.com as its common callback and fallback origin');
  }

  const webOriginAllowlist = new Set(PUBLIC_WEB_ORIGINS);
  if (nodeEnv !== 'production') {
    webOriginAllowlist.add(callbackOrigin);
    webOriginAllowlist.add(frontendOrigin);
    webOriginAllowlist.add('http://localhost:8080');
    webOriginAllowlist.add('http://localhost:8081');
    webOriginAllowlist.add('http://127.0.0.1:8080');
    webOriginAllowlist.add('http://127.0.0.1:8081');
  }

  return {
    clientId,
    clientSecret,
    googleCallbackUri,
    webCallbackUrl,
    frontendOrigin,
    webOriginAllowlist,
    allowLocalHttp,
    // Android App Links are opt-in. An absent or malformed value disables only
    // Android V2; website OAuth remains available without Android domain setup.
    androidCallbackUrl: parseAndroidCallbackUrl(env.GOOGLE_OAUTH_ANDROID_CALLBACK_URL),
    transactionTtlMs: TRANSACTION_TTL_MS,
    handoffTtlMs: HANDOFF_TTL_MS,
    processingLeaseMs: PROCESSING_LEASE_MS,
    cleanupRetentionMs: CLEANUP_RETENTION_MS,
  };
};

const setNoStoreHeaders = (res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Referrer-Policy', 'no-referrer');
};

const safeErrorResponse = (res, status, code) => {
  setNoStoreHeaders(res);
  return res.status(status).json({ success: false, error: code });
};

const safeWebErrorRedirect = (res, callbackUrl, code) => {
  setNoStoreHeaders(res);
  return res.redirect(302, callbackFragmentUrl(callbackUrl, { error: code }));
};

const safeClientErrorRedirect = (res, client, callbackUrl, clientTransactionId, code) => {
  if (client === 'web') return safeWebErrorRedirect(res, callbackUrl, code);
  if (client !== 'android' || !callbackUrl || !isClientTransactionId(clientTransactionId)) {
    return safeErrorResponse(res, 400, code);
  }
  setNoStoreHeaders(res);
  const url = new URL(callbackUrl);
  url.searchParams.set('client_transaction_id', clientTransactionId);
  url.searchParams.set('error', code);
  return res.redirect(302, url.toString());
};

const clientHandoffCallbackUrl = (client, callbackUrl, clientTransactionId, code) => {
  if (client === 'web') return callbackFragmentUrl(callbackUrl, { code });
  const url = new URL(callbackUrl);
  url.searchParams.set('code', code);
  url.searchParams.set('client_transaction_id', clientTransactionId);
  return url.toString();
};

const safeGoogleClaims = (claims, { clientId, nonceHash, now }) => {
  if (!claims || typeof claims !== 'object') return null;

  const issuer = String(claims.iss || '');
  if (issuer !== 'https://accounts.google.com' && issuer !== 'accounts.google.com') return null;
  if (claims.aud !== clientId || (claims.azp && claims.azp !== clientId)) return null;
  if (!Number.isFinite(Number(claims.exp)) || Number(claims.exp) * 1000 <= now) return null;
  if (Number.isFinite(Number(claims.iat)) && Number(claims.iat) * 1000 > now + 5 * 60 * 1000) return null;
  if (claims.email_verified !== true) return null;
  if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 255) return null;
  if (typeof claims.email !== 'string' || !claims.email.trim() || claims.email.length > 320) return null;
  if (typeof claims.nonce !== 'string' || !constantTimeStringEqual(sha256Hex(claims.nonce), nonceHash)) return null;

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: typeof claims.name === 'string' ? claims.name.trim().slice(0, 120) : '',
    picture: typeof claims.picture === 'string' ? claims.picture : '',
  };
};

const duplicateKey = (err) => Number(err?.code) === 11000;

const normalizeGooglePicture = (value) => {
  const picture = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\//i.test(picture) ? picture : '';
};

const androidProviderVerifier = (state, clientSecret) => crypto.createHmac('sha256', clientSecret)
  .update('vrs-android-google-provider-pkce:' + state)
  .digest('base64url');

const isEligibleGoogleUser = (user, client, redirectPath) => {
  if (!user || user.isSuspended) return false;
  if (client !== 'android') return true;
  if (user.role === 'partner') return user.partnerStatus === 'approved';
  return user.role === 'user' && redirectPath !== '/partner';
};

const createGoogleOAuthV2Router = (options = {}) => {
  const router = express.Router();
  const userModel = options.UserModel || User;
  const transactionStore = options.transactionStore || createMongooseOAuthTransactionStore(OAuthTransaction);
  const requireAuth = options.requireAuth || protect;
  const configProvider = options.configProvider || readGoogleOAuthV2Config;
  const googleClientFactory = options.googleClientFactory || ((config) =>
    new OAuth2Client(config.clientId, config.clientSecret, config.googleCallbackUri));
  const clock = options.clock || (() => Date.now());
  const tokenIssuer = options.tokenIssuer || ((userId) => {
    if (!process.env.JWT_SECRET || !process.env.JWT_EXPIRE) throw new Error('JWT is unavailable');
    return jwt.sign({ id: String(userId) }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE });
  });

  const getConfig = () => {
    try {
      return configProvider();
    } catch {
      return null;
    }
  };

  const markClaimFailed = async (transaction, claimId, failureCode) => {
    try {
      await transactionStore.failClaim(String(transaction._id), claimId, failureCode);
    } catch {
      // Do not log OAuth state, provider codes, or verification errors.
    }
  };

  const findLinkedGoogleUser = async (sub) => {
    const matches = await userModel.find({ googleId: sub }).limit(2).lean();
    if (matches.length > 1) return { error: 'identity_conflict' };
    if (matches.length === 1) return { user: matches[0] };
    return null;
  };

  const backfillGoogleAvatar = async (resolved, identity) => {
    const googlePicture = normalizeGooglePicture(identity?.picture);
    if (!resolved?.user || resolved.user.avatar || !googlePicture) return resolved;

    if (typeof userModel.updateOne !== 'function') {
      return { user: { ...resolved.user, avatar: googlePicture } };
    }

    const updateResult = await userModel.updateOne(
      {
        _id: resolved.user._id,
        googleId: identity.sub,
        $or: [
          { avatar: { $exists: false } },
          { avatar: null },
          { avatar: '' },
        ],
      },
      { $set: { avatar: googlePicture } },
    );
    const matchedCount = Number(updateResult?.matchedCount ?? updateResult?.n ?? 0);
    if (updateResult && matchedCount === 0) {
      const current = await userModel.findById(resolved.user._id).lean();
      return { user: current || resolved.user };
    }
    return { user: { ...resolved.user, avatar: googlePicture } };
  };

  const resolveGoogleUser = async (identity, allowRegistration) => {
    const linked = await findLinkedGoogleUser(identity.sub);
    if (linked?.user) return backfillGoogleAvatar(linked, identity);
    if (linked) return linked;

    const emailMatch = await userModel.findOne({ email: identity.email }).lean();
    if (emailMatch) {
      return {
        error: emailMatch.googleId && emailMatch.googleId !== identity.sub
          ? 'identity_conflict'
          : 'account_link_required',
      };
    }

    if (!allowRegistration) return { error: 'partner_account_required' };

    const displayName = identity.name || identity.email.split('@')[0] || 'Google user';
    try {
      const user = await userModel.create({
        name: displayName,
        email: identity.email,
        avatar: normalizeGooglePicture(identity.picture) || undefined,
        googleId: identity.sub,
        authProvider: 'google',
        role: 'user',
      });
      return { user: user.toObject ? user.toObject() : user };
    } catch (err) {
      if (!duplicateKey(err)) throw err;
      const bySubject = await findLinkedGoogleUser(identity.sub);
      if (bySubject?.user) return backfillGoogleAvatar(bySubject, identity);
      const byEmail = await userModel.findOne({ email: identity.email }).lean();
      if (byEmail) {
        return { error: byEmail.googleId && byEmail.googleId !== identity.sub ? 'identity_conflict' : 'account_link_required' };
      }
      return { error: 'identity_conflict' };
    }
  };

  router.get('/start', async (req, res) => {
    setNoStoreHeaders(res);
    const client = req.query.client;
    const clientTransactionId = req.query.client_transaction_id;
    const config = getConfig();
    if (!config) {
      // Keep provider/configuration failures inside the app callback instead of
      // showing a raw JSON response in the customer's browser or WebView.
      if (client === 'web') {
        try {
          const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
          const allowLocalHttp = (nodeEnv === 'development' || nodeEnv === 'test') &&
            String(process.env.OAUTH_V2_ALLOW_LOCAL_HTTP || '').trim().toLowerCase() === 'true';
          const callbackUrl = parseFixedHttpsUrl(
            process.env.GOOGLE_OAUTH_V2_WEB_CALLBACK_URL,
            WEB_CALLBACK_PATH,
            { allowLocalHttp },
          );
          return safeWebErrorRedirect(res, callbackUrl, 'google_oauth_unavailable');
        } catch {
          return safeErrorResponse(res, 503, 'oauth_unavailable');
        }
      }
      if (client === 'android') {
        const callbackUrl = parseAndroidCallbackUrl(process.env.GOOGLE_OAUTH_ANDROID_CALLBACK_URL);
        if (callbackUrl && isClientTransactionId(clientTransactionId)) {
          return safeClientErrorRedirect(res, client, callbackUrl, clientTransactionId, 'android_oauth_unavailable');
        }
      }
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }

    const challenge = req.query.code_challenge;
    const method = req.query.code_challenge_method;
    const requestedWebOrigin = typeof req.query.site_origin === 'string' ? req.query.site_origin : undefined;
    const redirectPath = normalizeInternalRedirectPath(
      typeof req.query.redirect_path === 'string' ? req.query.redirect_path : '/'
    );
    const callbackUrl = expectedCallbackUrl(client, config);
    const webOrigin = client === 'web' ? resolveWebsiteOrigin(requestedWebOrigin, config) : null;
    if (client === 'android' && !callbackUrl) {
      return safeErrorResponse(res, 503, 'android_oauth_unavailable');
    }
    if (
      (client !== 'web' && client !== 'android') ||
      method !== 'S256' ||
      !isPkceChallenge(challenge) ||
      !redirectPath ||
      (client === 'web' && !webOrigin) ||
      (client === 'android' && !isClientTransactionId(clientTransactionId)) ||
      (client === 'web' && clientTransactionId !== undefined) ||
      (client === 'android' && requestedWebOrigin !== undefined) ||
      CLIENT_CALLBACK_URL_PARAMS.some((key) => Object.hasOwn(req.query, key))
    ) {
      return safeErrorResponse(res, 400, 'invalid_oauth_request');
    }

    const now = clock();
    const state = randomBase64Url();
    const nonce = randomBase64Url();
    const transactionExpiresAt = new Date(now + config.transactionTtlMs);
    const cleanupAt = new Date(transactionExpiresAt.getTime() + config.cleanupRetentionMs);
    try {
      await transactionStore.create({
        stateHash: sha256Hex(state),
        nonceHash: sha256Hex(nonce),
        client,
        purpose: 'login',
        redirectPath,
        googleCallbackUri: config.googleCallbackUri,
        clientCallbackUrl: callbackUrl,
        ...(client === 'web' ? { webOrigin } : {}),
        ...(client === 'android' ? { clientTransactionId } : {}),
        codeChallenge: challenge,
        transactionExpiresAt,
        status: 'pending',
        cleanupAt,
      });

      const googleClient = googleClientFactory(config);
      const authorizationUrl = googleClient.generateAuthUrl({
        access_type: 'online',
        prompt: 'select_account',
        scope: ['openid', 'email', 'profile'],
        state,
        nonce,
        redirect_uri: config.googleCallbackUri,
        ...(client === 'android' ? {
          code_challenge_method: 'S256',
          code_challenge: pkceChallengeFromVerifier(androidProviderVerifier(state, config.clientSecret)),
        } : {}),
      });
      return res.redirect(302, authorizationUrl);
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }
  });

  router.get('/callback', async (req, res) => {
    setNoStoreHeaders(res);
    const config = getConfig();
    if (!config) return safeErrorResponse(res, 503, 'oauth_unavailable');

    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!STATE_PATTERN.test(state)) return safeErrorResponse(res, 400, 'invalid_oauth_transaction');

    const stateHash = sha256Hex(state);
    const now = clock();
    const claimId = crypto.randomUUID();
    let prior;
    let transaction;
    try {
      prior = await transactionStore.findByStateHash(stateHash);
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }

    if (!prior) return safeErrorResponse(res, 400, 'invalid_oauth_transaction');
    const providerCallbackUrl = expectedCallbackUrl(prior.client, config);
    const returnOrigin = prior.client === 'web'
      ? resolveWebsiteOrigin(prior.webOrigin, config)
      : null;
    const returnCallbackUrl = prior.client === 'web'
      ? (returnOrigin ? websiteCallbackUrl(returnOrigin) : null)
      : providerCallbackUrl;
    const validPrior = prior.purpose === 'login' &&
      prior.googleCallbackUri === config.googleCallbackUri &&
      providerCallbackUrl &&
      returnCallbackUrl &&
      prior.clientCallbackUrl === providerCallbackUrl &&
      (prior.client === 'web'
        ? prior.clientTransactionId === undefined
        : prior.client === 'android' && isClientTransactionId(prior.clientTransactionId));
    if (!validPrior) return safeErrorResponse(res, 400, 'invalid_oauth_transaction');

    try {
      if (prior.status === 'processing' && prior.processingLeaseUntil && new Date(prior.processingLeaseUntil).getTime() <= now) {
        await transactionStore.recoverAbandoned(stateHash, new Date(now));
      }
      if (prior.status === 'pending' && new Date(prior.transactionExpiresAt).getTime() <= now) {
        await transactionStore.expirePending(String(prior._id), prior.client, new Date(now));
        return safeClientErrorRedirect(res, prior.client, returnCallbackUrl, prior.clientTransactionId, 'oauth_expired');
      }
      transaction = await transactionStore.claimState(
        stateHash,
        prior.client,
        claimId,
        new Date(now),
        new Date(now + config.processingLeaseMs)
      );
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }
    if (!transaction) {
      return safeErrorResponse(res, 400, 'invalid_oauth_transaction');
    }

    if (
      transaction.client !== prior.client ||
      transaction.purpose !== 'login' ||
      transaction.googleCallbackUri !== config.googleCallbackUri ||
      transaction.clientCallbackUrl !== providerCallbackUrl ||
      (transaction.client === 'web' && transaction.webOrigin !== prior.webOrigin) ||
      transaction.clientTransactionId !== prior.clientTransactionId
    ) {
      await markClaimFailed(transaction, claimId, 'provider_error');
      return safeErrorResponse(res, 400, 'invalid_oauth_transaction');
    }

    if (req.query.error) {
      await markClaimFailed(transaction, claimId, 'cancelled');
      return safeClientErrorRedirect(res, transaction.client, returnCallbackUrl, transaction.clientTransactionId, 'oauth_cancelled');
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code || code.length > 4096) {
      await markClaimFailed(transaction, claimId, 'provider_error');
      return safeClientErrorRedirect(res, transaction.client, returnCallbackUrl, transaction.clientTransactionId, 'oauth_failed');
    }

    try {
      const googleClient = googleClientFactory(config);
      const tokenResult = await googleClient.getToken({
        code,
        redirect_uri: config.googleCallbackUri,
        ...(transaction.client === 'android' ? {
          codeVerifier: androidProviderVerifier(state, config.clientSecret),
        } : {}),
      });
      const idToken = tokenResult?.tokens?.id_token || tokenResult?.id_token;
      if (typeof idToken !== 'string' || !idToken) throw new Error('Invalid Google response');

      const ticket = await googleClient.verifyIdToken({ idToken, audience: config.clientId });
      const claims = ticket?.getPayload?.();
      const identity = safeGoogleClaims(claims, {
        clientId: config.clientId,
        nonceHash: transaction.nonceHash,
        now: clock(),
      });
      if (!identity) {
        await markClaimFailed(transaction, claimId, 'provider_error');
        return safeClientErrorRedirect(res, transaction.client, returnCallbackUrl, transaction.clientTransactionId, 'oauth_failed');
      }

      const partnerLogin = transaction.client === 'android' && transaction.redirectPath === '/partner';
      const resolved = await resolveGoogleUser(identity, !partnerLogin);
      if (!isEligibleGoogleUser(resolved.user, transaction.client, transaction.redirectPath)) {
        await markClaimFailed(transaction, claimId, 'provider_error');
        const safeCode = resolved.error === 'account_link_required'
          ? 'account_link_required'
          : partnerLogin ? 'partner_account_required' : 'oauth_failed';
        return safeClientErrorRedirect(res, transaction.client, returnCallbackUrl, transaction.clientTransactionId, safeCode);
      }

      const handoffCode = randomBase64Url();
      const handoffExpiresAt = new Date(clock() + config.handoffTtlMs);
      const issued = await transactionStore.issueHandoff({
        id: String(transaction._id),
        client: transaction.client,
        clientTransactionId: transaction.clientTransactionId,
        clientCallbackUrl: transaction.clientCallbackUrl,
        claimId,
        userId: resolved.user._id,
        handoffCodeHash: sha256Hex(handoffCode),
        now: new Date(clock()),
        handoffExpiresAt,
      });
      if (!issued) {
        await markClaimFailed(transaction, claimId, 'processing_timeout');
        return safeClientErrorRedirect(res, transaction.client, returnCallbackUrl, transaction.clientTransactionId, 'oauth_expired');
      }

      setNoStoreHeaders(res);
      return res.redirect(302, clientHandoffCallbackUrl(
        transaction.client,
        returnCallbackUrl,
        transaction.clientTransactionId,
        handoffCode
      ));
    } catch {
      await markClaimFailed(transaction, claimId, 'provider_error');
      return safeClientErrorRedirect(res, transaction.client, transaction.clientCallbackUrl, transaction.clientTransactionId, 'oauth_failed');
    }
  });

  router.post('/exchange', async (req, res) => {
    setNoStoreHeaders(res);
    const config = getConfig();
    if (!config) return safeErrorResponse(res, 503, 'oauth_unavailable');

    const {
      client,
      code,
      code_verifier: verifier,
      client_transaction_id: clientTransactionId,
      site_origin: siteOrigin,
    } = req.body || {};
    const requestedWebOrigin = typeof siteOrigin === 'string' ? siteOrigin : undefined;
    const webOrigin = client === 'web' ? resolveWebsiteOrigin(requestedWebOrigin, config) : null;
    if (
      (client !== 'web' && client !== 'android') ||
      !HANDOFF_PATTERN.test(String(code || '')) ||
      !isPkceVerifier(verifier) ||
      (client === 'web' && !webOrigin) ||
      (client === 'android' && !isClientTransactionId(clientTransactionId)) ||
      (client === 'web' && clientTransactionId !== undefined)
      || (client === 'android' && siteOrigin !== undefined)
    ) {
      return safeErrorResponse(res, 400, 'invalid_oauth_handoff');
    }

    const codeChallenge = pkceChallengeFromVerifier(verifier);
    const handoffCodeHash = sha256Hex(code);
    const now = new Date(clock());
    let candidate;
    try {
      candidate = await transactionStore.findHandoff({ handoffCodeHash, client, clientTransactionId, codeChallenge, now });
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }
    const candidateWebOrigin = candidate?.client === 'web'
      ? resolveWebsiteOrigin(candidate.webOrigin, config)
      : null;
    if (!candidate?.userId || (client === 'web' && candidateWebOrigin !== webOrigin)) {
      return safeErrorResponse(res, 400, 'invalid_oauth_handoff');
    }

    let user;
    let token;
    let serializedUser;
    try {
      user = await userModel.findById(candidate.userId).lean();
      if (!isEligibleGoogleUser(user, client, candidate.redirectPath)) {
        return safeErrorResponse(res, 400, 'invalid_oauth_handoff');
      }
      token = tokenIssuer(user._id);
      if (typeof token !== 'string' || !token) throw new Error('Token issuance failed');
      serializedUser = serializeSelfUser(user);
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }

    let consumed;
    try {
      consumed = await transactionStore.consumeHandoff({
        id: String(candidate._id),
        handoffCodeHash,
        client,
        clientTransactionId,
        codeChallenge,
        now: new Date(clock()),
      });
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }
    if (!consumed) return safeErrorResponse(res, 400, 'invalid_oauth_handoff');

    try {
      return res.status(200).json({
        success: true,
        token,
        user: serializedUser,
        redirectPath: consumed.redirectPath,
      });
    } catch {
      return safeErrorResponse(res, 503, 'oauth_unavailable');
    }
  });

  // Account linking stays unavailable until a recent reauthentication/step-up
  // flow exists. Authentication alone is not sufficient proof for linking.
  router.post('/link/start', requireAuth, (_req, res) =>
    safeErrorResponse(res, 501, 'reauthentication_required')
  );

  return router;
};

const googleOAuthV2Router = createGoogleOAuthV2Router();
googleOAuthV2Router.createGoogleOAuthV2Router = createGoogleOAuthV2Router;
googleOAuthV2Router.readGoogleOAuthV2Config = readGoogleOAuthV2Config;
googleOAuthV2Router.safeGoogleClaims = safeGoogleClaims;

module.exports = googleOAuthV2Router;
