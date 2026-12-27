// Clerk's own scripts, loaded only by an online copy that signs in with Clerk.
// Load order and globals follow Clerk's JavaScript quickstart.

export interface ClerkClient {
  user:
    | { id: string; fullName?: string | null; primaryEmailAddress?: { emailAddress: string } | null }
    | null
    | undefined;
  session: { getToken(): Promise<string | null> } | null | undefined;
  load(options: object): Promise<void>;
  addListener(listener: () => void): () => void;
  mountSignIn(node: HTMLDivElement, options?: object): void;
  unmountSignIn(node: HTMLDivElement): void;
  signOut(): Promise<void>;
}

function script(src: string, key?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.crossOrigin = "anonymous";
    if (key) el.dataset.clerkPublishableKey = key;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.append(el);
  });
}

let loading: Promise<ClerkClient> | null = null;

export function loadClerk(publishableKey: string): Promise<ClerkClient> {
  loading ??= (async () => {
    const host = atob(publishableKey.split("_")[2]).slice(0, -1);
    await script(`https://${host}/npm/@clerk/ui@1/dist/ui.browser.js`);
    await script(`https://${host}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, publishableKey);
    const clerk = (window as any).Clerk as ClerkClient;
    await clerk.load({ ui: { ClerkUI: (window as any).__internal_ClerkUICtor } });
    return clerk;
  })();
  loading.catch(() => (loading = null));
  return loading;
}
