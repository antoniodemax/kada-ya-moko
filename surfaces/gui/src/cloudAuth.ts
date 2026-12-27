// Hosted-dashboard sign-in gate (remote-home-design.md §Cloud dashboard).
//
// Runs BEFORE React renders. The backend's /v1/capabilities says whether this
// deployment wants a login (server-driven `auth` block — the bundle itself
// carries no tenant identifiers). When it does, the Auth0 access token becomes
// the app-wide API token: the same global the desktop shell injects, so every
// existing fetch/WebSocket authenticates with zero per-endpoint changes.
//
// Desktop and the OSS acceptor skeleton advertise no `auth` block and skip
// all of this — the gate resolves immediately.

import { API_UNAUTHORIZED, getActiveOrg, getMe, httpBase, setActiveOrg, type MeInfo } from "./api";

const ORG_STORAGE_KEY = "ocw.cloud.org";
const SERVER_TOKEN_KEY = "syntra.token";
const ACCOUNT_KEY = "syntra.account";

export type LoginResult = "ok" | "wrong" | "not_allowed" | "throttled" | "offline";
/** Who is signed in to this online copy: a name or email, "" when the login has none (the
 * password login), or null when this is not an online copy. */
export function hostedAccount(): string | null {
  return hosted ? localStorage.getItem(ACCOUNT_KEY) || "" : null;
}
let hosted = false;

export interface LoginPage {
  clerkKey: string | null; // null: ask for the server's password instead
  login: (body: { password: string } | { clerk_token: string }, account?: string) => Promise<LoginResult>;
}
type ShowLogin = (page: LoginPage) => void;

let me: MeInfo | null = null;
let signOutImpl: (() => Promise<void>) | null = null;

/** Identity + memberships resolved at boot (hosted cloud only). */
export function cloudMe(): MeInfo | null {
  return me;
}

export function canSignOut(): boolean {
  return signOutImpl !== null;
}

/** Org policy (OPE-150): may this browser push keys in the active org? The
 * API refuses regardless — this only decides whether to OFFER the button. */
export function keyPushAllowed(): boolean {
  return me?.policies?.key_push !== false;
}

export async function cloudSignOut(): Promise<void> {
  if (signOutImpl) await signOutImpl();
}

// switchOrg removed 2026-08-31 (spec §"One login, one org"): the org is a
// function of the signed-in identity; the stored-org resolution below stays
// only to honor an already-persisted selection until it ages out.

async function resolveOrg(): Promise<void> {
  try {
    me = await getMe();
  } catch {
    return; // backend without /v1/me (skeleton) — org-less single tenant
  }
  let stored = "";
  try {
    stored = localStorage.getItem(ORG_STORAGE_KEY) || "";
  } catch {
    /* no storage */
  }
  const valid = new Set(me.orgs.map((o) => o.id));
  setActiveOrg(stored && valid.has(stored) ? stored : me.org_id);
  if (getActiveOrg() !== me.org_id) {
    // Re-read under the selected org so `me.org_id` mirrors what every
    // subsequent request will resolve to.
    try {
      me = await getMe();
    } catch {
      /* keep the boot read */
    }
  }
}

/** Whether boot should wait on this gate at all. Hosted dashboards are the
 * only https deployments; desktop (tauri://, http loopback) and dev servers
 * render synchronously, exactly as before the gate existed. */
export function shouldGate(): boolean {
  if ((import.meta as any).env?.VITE_CLOUD_AUTH === "1") return true; // dev opt-in
  return typeof location !== "undefined" && location.protocol === "https:";
}

function setToken(token: string): void {
  (globalThis as any).__COWORKER_API_TOKEN__ = token;
}

/** Trade a password or a Clerk session token for this server's API token. */
async function exchange(body: { password: string } | { clerk_token: string }): Promise<LoginResult> {
  try {
    const res = await globalThis.fetch(`${httpBase()}/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const { token } = await res.json();
      localStorage.setItem(SERVER_TOKEN_KEY, token);
      setToken(token);
      return "ok";
    }
    const known: Record<number, LoginResult> = { 401: "wrong", 403: "not_allowed", 429: "throttled" };
    return known[res.status] ?? "offline";
  } catch {
    return "offline";
  }
}

/** Sign-in for a one-owner deployment (coworker/server/hosted.py). Resolves once a token is in
 * place; `showLogin` draws the sign-in page until then. */
async function hostedSignIn(clerkKey: string | null, showLogin: ShowLogin): Promise<void> {
  hosted = true;
  const forget = () => {
    localStorage.removeItem(SERVER_TOKEN_KEY);
    localStorage.removeItem(ACCOUNT_KEY);
    window.location.reload();
  };
  signOutImpl = async () => {
    if (clerkKey) {
      const { loadClerk } = await import("./clerk");
      await (await loadClerk(clerkKey)).signOut();
    }
    forget();
  };
  // The token is replaced when the login settings change; an old one lands back on the form.
  window.addEventListener(API_UNAUTHORIZED, forget);

  const stored = localStorage.getItem(SERVER_TOKEN_KEY);
  if (stored) {
    setToken(stored);
    return;
  }
  await new Promise<void>((resolve) => {
    showLogin({
      clerkKey,
      login: async (body, account = "") => {
        const result = await exchange(body);
        if (result === "ok") {
          localStorage.setItem(ACCOUNT_KEY, account);
          resolve();
        }
        return result;
      },
    });
  });
}

/** Resolve once the app may render. Never resolves when a login redirect is
 * underway — the navigation replaces the page. */
export async function initCloudAuth(showLogin: ShowLogin): Promise<void> {
  if ((globalThis as any).__COWORKER_API_TOKEN__) {
    return; // shell-injected token (desktop) wins; nothing to do
  }
  let caps: { mode?: string; auth?: { kind: string; domain: string; client_id: string; audience: string; publishable_key?: string } };
  try {
    caps = await (await globalThis.fetch(`${httpBase()}/v1/capabilities`)).json();
  } catch {
    // No backend yet: the app has its own retry. If the backend then turns out to want a
    // sign-in, start over so this gate can ask for it.
    window.addEventListener(API_UNAUTHORIZED, () => window.location.reload(), { once: true });
    return;
  }
  if (caps?.auth?.kind === "password") return hostedSignIn(null, showLogin);
  if (caps?.auth?.kind === "clerk") return hostedSignIn(caps.auth.publishable_key ?? "", showLogin);
  if (caps?.mode !== "cloud" || caps?.auth?.kind !== "auth0") return;

  const { createAuth0Client } = await import("@auth0/auth0-spa-js");
  const auth0 = await createAuth0Client({
    domain: caps.auth.domain,
    clientId: caps.auth.client_id,
    cacheLocation: "localstorage",
    authorizationParams: {
      audience: caps.auth.audience,
      redirect_uri: window.location.origin,
    },
  });

  const params = new URLSearchParams(window.location.search);
  if (params.has("code") && params.has("state")) {
    try {
      await auth0.handleRedirectCallback();
    } catch {
      /* stale state (reload of an old callback URL) — fall through */
    }
    window.history.replaceState({}, "", window.location.pathname);
  }

  try {
    const token = await auth0.getTokenSilently();
    (globalThis as any).__COWORKER_API_TOKEN__ = token;
  } catch {
    await auth0.loginWithRedirect();
    await new Promise<never>(() => {}); // navigating away — never render
  }

  signOutImpl = async () => {
    try {
      localStorage.removeItem(ORG_STORAGE_KEY);
    } catch {
      /* no storage */
    }
    await auth0.logout({ logoutParams: { returnTo: window.location.origin } });
  };
  await resolveOrg();
}
