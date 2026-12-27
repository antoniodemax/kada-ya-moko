import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { loadClerk, type ClerkClient } from "../clerk";
import type { LoginPage, LoginResult } from "../cloudAuth";
import { Icon } from "./Icon";

const accountLabel = ({ user }: ClerkClient): string =>
  user?.primaryEmailAddress?.emailAddress || user?.fullName || "";

type LoginError = Exclude<LoginResult, "ok">;

/** Sign-in page for an online copy. Never shown on the desktop. */
export function HostedLogin({ clerkKey, login }: LoginPage) {
  const { t } = useTranslation();
  return (
    <div className="app boot-splash login-page">
      <div className="login-card" data-testid="hosted-login">
        <Icon name="logo" size={56} />
        <h1 className="login-title">{t("login.title")}</h1>
        <p className="login-tagline">{t("boot.tagline")}</p>
        {clerkKey === null ? <PasswordForm login={login} /> : <ClerkSignIn clerkKey={clerkKey} login={login} />}
      </div>
    </div>
  );
}

function PasswordForm({ login }: Pick<LoginPage, "login">) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    const result = await login({ password });
    if (result === "ok") return; // the app replaces this page
    setError(result);
    setBusy(false);
  };

  return (
    <form className="login-form" onSubmit={submit}>
      <label className="login-label" htmlFor="login-password">
        {t("login.password")}
      </label>
      <input
        id="login-password"
        className="login-input"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-invalid={error === "wrong"}
        aria-describedby="login-error"
      />
      <p id="login-error" className="login-error" role="alert">
        {error && t(`login.${error}`)}
      </p>
      <button className="login-submit" type="submit" disabled={busy || !password}>
        {busy ? t("login.busy") : t("login.submit")}
      </button>
    </form>
  );
}

function ClerkSignIn({ clerkKey, login }: { clerkKey: string; login: LoginPage["login"] }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [clerk, setClerk] = useState<ClerkClient | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [error, setError] = useState<LoginError | null>(null);

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    loadClerk(clerkKey).then(
      (loaded) => {
        if (gone) return;
        const sync = () => setUserId(loaded.session ? (loaded.user?.id ?? null) : null);
        stop = loaded.addListener(sync);
        sync();
        setClerk(loaded);
      },
      () => !gone && setError("offline"),
    );
    return () => {
      gone = true;
      stop();
    };
  }, [clerkKey]);

  // Signed out: Clerk's own form.
  useEffect(() => {
    const node = box.current;
    if (!clerk || userId || !node) return;
    clerk.mountSignIn(node, {
      routing: "hash",
      fallbackRedirectUrl: window.location.origin,
      signUpFallbackRedirectUrl: window.location.origin,
      appearance: {
        variables: {
          colorPrimary: "var(--accent-fill)",
          colorPrimaryForeground: "#fff",
          colorBackground: "var(--panel)",
          colorForeground: "var(--ink)",
          colorMutedForeground: "var(--muted)",
          colorInput: "var(--panel)",
          colorInputForeground: "var(--ink)",
          colorNeutral: "var(--ink)",
          fontFamily: "inherit",
        },
        elements: { header: { display: "none" }, rootBox: { width: "100%" }, cardBox: { width: "100%", maxWidth: "none", boxShadow: "none", border: "0", borderRadius: "0" } },
      },
    });
    return () => clerk.unmountSignIn(node);
  }, [clerk, userId]);

  // Signed in to Clerk: ask the server whether this person is an owner.
  useEffect(() => {
    if (!clerk || !userId) return;
    let gone = false;
    setError(null);
    (async () => {
      const token = await clerk.session?.getToken().catch(() => null);
      if (gone) return;
      const result = token ? await login({ clerk_token: token }, accountLabel(clerk)) : "offline";
      if (!gone && result !== "ok") setError(result);
    })();
    return () => {
      gone = true;
    };
  }, [clerk, userId, login]);

  if (error) {
    return (
      <div className="login-form">
        <p className="login-error" role="alert">
          {error === "wrong" ? t("login.invalid") : t(`login.${error}`)}
        </p>
        {error === "not_allowed" && (
          <p className="login-id">
            {t("login.your_id")} <code>{userId}</code>
          </p>
        )}
        <button
          className="login-submit"
          onClick={async () => {
            if (error !== "offline") await clerk?.signOut();
            window.location.reload();
          }}
        >
          {error === "offline" ? t("login.retry") : t("login.other_account")}
        </button>
      </div>
    );
  }
  if (!clerk || userId) return <p className="login-tagline">{t("login.busy")}</p>;
  return (
    <div className="login-clerk">
      {/* Clerk replaces the class of the element it mounts in. */}
      <div ref={box} />
    </div>
  );
}
