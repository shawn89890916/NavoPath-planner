import "./auth-compact.css";
import { useId, useState } from "react";
import { t, type Language } from "./i18n";
import { ProductIcon } from "./WorkspacePresentation";
import PasswordResetRequest from "./components/PasswordResetRequest";
import { UiEyeIcon } from "./components/UiIcons";
import { Button } from "./components/UiPrimitives";

export default function AuthGate(props: {
  lang: Language;
  embedded?: boolean;
  busy: boolean;
  error: string;
  notice: { type: "confirm-email"; email: string } | null;
  onSubmit: (email: string, password: string) => Promise<void>;
  onResend: (email: string) => Promise<void>;
  onContinueAfterConfirm: (email: string) => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
}) {
  const [forgotPassword, setForgotPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  const policyId = useId();
  const zh = props.lang === "zh";
  const label = (key: string) => t(props.lang, "auth." + key);
  const visibilityLabel = showPassword ? (zh ? "隐藏密码" : "Hide password") : label("showPassword");
  const notice = props.notice?.email === email.trim() || !email ? props.notice : null;
  const feedback = props.error === "signup_disabled"
    ? zh ? "云端暂未开放新账号注册。已有账号仍可尝试登录，也可以继续本机使用。" : "New cloud registrations are currently closed. You can still try signing in or continue locally."
    : props.error;
  const Wrapper = props.embedded ? "div" : "main";
  const policyHref = `${typeof location !== "undefined" && location.protocol === "file:" ? "https://navopath.com" : ""}/privacy?lang=${props.lang}`;
  return (
    <Wrapper className={props.embedded ? undefined : "df-auth-shell"}>
      <section className={props.embedded ? "df-auth-card df-auth-card--embedded" : "df-auth-card"}>
        {!props.embedded && <div className="df-auth-brand"><ProductIcon /><h1>NavoPath</h1></div>}
        {forgotPassword
          ? <PasswordResetRequest lang={props.lang} email={email} showEmailPrompt={props.embedded} onRequest={props.onForgotPassword} onBack={() => setForgotPassword(false)} />
          : <form className="df-auth-compact" onSubmit={event => {
            event.preventDefault();
            if (!props.busy && email.trim() && password) void props.onSubmit(email.trim(), password);
          }}>
            <label>{label("email")}<input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" required /></label>
            <div className="df-auth-password-field">
              <div className="df-auth-password-heading">
                <label htmlFor={passwordId}>{label("password")}</label>
                <Button type="button" variant="ghost" className="df-auth-forgot" disabled={props.busy} onClick={() => setForgotPassword(true)}>{label("forgotPassword")}</Button>
              </div>
              <div className="df-auth-password-input">
                <input id={passwordId} type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required />
                <Button type="button" variant="ghost" className="df-auth-reveal" aria-label={visibilityLabel} title={visibilityLabel} aria-controls={passwordId} onClick={() => setShowPassword(value => !value)}>
                  <UiEyeIcon aria-hidden="true" />
                  {showPassword && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4l16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>}
                </Button>
              </div>
            </div>
            <button className="df-auth-submit" type="submit" aria-describedby={policyId} disabled={props.busy || !email.trim() || !password}>
              {props.busy ? label("processing") : zh ? "登录或注册" : "Sign in or register"}
            </button>
            <p id={policyId} className="df-auth-policy">{zh ? "登录或注册即代表你已阅读并同意" : "By signing in or registering, you agree to the "}
              <a href={policyHref} target="_blank" rel="noopener noreferrer">{zh ? "《隐私政策》" : "Privacy Policy"}</a>{zh ? "。" : "."}
            </p>
            {feedback && <p className="df-auth-error" role="alert">{feedback}</p>}
            {notice && <div className="df-auth-notice" role="status">
              <strong>{label("checkInbox")}</strong>
              <span>{zh ? "若收到确认邮件，请完成邮箱验证后再登录。如果你已有账号，请检查密码，或使用「忘记密码」。" : "If you receive a confirmation email, verify your address and sign in again. If you already have an account, check your password or reset it."}</span>
              <div className="df-auth-notice-actions">
                <button type="button" disabled={props.busy} onClick={() => { void props.onResend(notice.email); }}>{label("resend")}</button>
                <button type="button" disabled={props.busy} onClick={() => { void props.onContinueAfterConfirm(notice.email); }}>{label("confirmedGoLogin")}</button>
              </div>
            </div>}
          </form>}
      </section>
    </Wrapper>
  );
}
