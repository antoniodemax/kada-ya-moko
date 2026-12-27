import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { LoginResult, PasswordLogin } from "../cloudAuth";
import { Icon } from "./Icon";

/** Sign-in page for a password-protected online copy. Never shown on the desktop. */
export function HostedLogin({ login }: { login: PasswordLogin }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Exclude<LoginResult, "ok"> | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    const result = await login(password);
    if (result === "ok") return; // the app replaces this page
    setError(result);
    setBusy(false);
  };

  return (
    <div className="app boot-splash">
      <form className="login-card" onSubmit={submit} data-testid="hosted-login">
        <Icon name="logo" size={56} />
        <h1 className="login-title">{t("login.title")}</h1>
        <p className="login-tagline">{t("boot.tagline")}</p>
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
    </div>
  );
}
