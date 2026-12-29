import { PublicClientApplication } from '@azure/msal-browser';

import { BOOT } from './siteConfig.js';

// The client and tenant IDs come from public/config.json (see siteConfig.js
// and SETUP.md); main.jsx loads it before anything here runs.
const REDIRECT_URI = window.location.origin + window.location.pathname;
const isPlaceholder = v => !v || /^YOUR_/i.test(v) || /paste/i.test(v);

function msalConfig() {
  return {
    auth: {
      clientId: BOOT.clientId,
      authority: `https://login.microsoftonline.com/${BOOT.tenantId}`,
      redirectUri: REDIRECT_URI,
    },
    cache: {
      cacheLocation: 'localStorage',
      storeAuthStateInCookie: false,
    },
  };
}

const loginRequest = {
  scopes: ['Sites.Read.All', 'Files.Read.All'],
};

let msalInstance = null;

export async function initAuth() {
  if (!isConfigured()) return null;
  msalInstance = new PublicClientApplication(msalConfig());
  await msalInstance.initialize();
  const response = await msalInstance.handleRedirectPromise();
  if (response) return response.accessToken;
  const accounts = msalInstance.getAllAccounts();
  if (accounts.length > 0) {
    msalInstance.setActiveAccount(accounts[0]);
    try {
      const tokenResponse = await msalInstance.acquireTokenSilent(loginRequest);
      return tokenResponse.accessToken;
    } catch {
      return null;
    }
  }
  return null;
}

export async function login() {
  if (!msalInstance) await initAuth();
  if (!msalInstance) throw new Error('Auth not configured — set clientId and tenantId in public/config.json');
  try {
    const response = await msalInstance.loginPopup(loginRequest);
    msalInstance.setActiveAccount(response.account);
    return response.accessToken;
  } catch (err) {
    console.error('Login failed:', err);
    throw err;
  }
}

export async function getToken() {
  if (!msalInstance) return null;
  const accounts = msalInstance.getAllAccounts();
  if (accounts.length === 0) return null;
  msalInstance.setActiveAccount(accounts[0]);
  try {
    const response = await msalInstance.acquireTokenSilent(loginRequest);
    return response.accessToken;
  } catch {
    const response = await msalInstance.loginPopup(loginRequest);
    return response.accessToken;
  }
}

// A token without ever opening a sign-in window: for background checks.
export async function getTokenSilent() {
  const account = msalInstance?.getAllAccounts()[0];
  if (!account) return null;
  try { return (await msalInstance.acquireTokenSilent({ ...loginRequest, account })).accessToken; }
  catch { return null; }
}

export function isConfigured() {
  return !isPlaceholder(BOOT.clientId) && !isPlaceholder(BOOT.tenantId);
}

// Acquire a token for a specific set of scopes (e.g. Teams messaging scopes
// that aren't in the default loginRequest). Uses incremental consent: the
// user is prompted the first time these scopes are requested, then silent.
// Does not alter the default sign-in scopes above.
export async function getTokenForScopes(scopes) {
  if (!msalInstance) await initAuth();
  if (!msalInstance) throw new Error('Auth not configured — set clientId and tenantId in public/config.json');
  const accounts = msalInstance.getAllAccounts();
  if (accounts.length === 0) {
    const r = await msalInstance.loginPopup({ scopes });
    msalInstance.setActiveAccount(r.account);
    return r.accessToken;
  }
  msalInstance.setActiveAccount(accounts[0]);
  const request = { scopes, account: accounts[0] };
  try {
    const r = await msalInstance.acquireTokenSilent(request);
    return r.accessToken;
  } catch {
    // Silent fails when the user hasn't yet consented to these scopes.
    const r = await msalInstance.acquireTokenPopup(request);
    return r.accessToken;
  }
}
