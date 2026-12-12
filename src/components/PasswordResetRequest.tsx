import { useState } from "react";
import { t, type Language } from "../i18n";
import { Button } from "./UiPrimitives";

export default function PasswordResetRequest({ lang, email, onRequest, onBack, showEmailPrompt = false }: {
  lang: Language;
  email: string;
  onRequest: (email: string) => Promise<void>;
  onBack: () => void;
  showEmailPrompt?: boolean;
}) {
  const [address, setAddress] = useState(email);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const label = (key: string) => t(lang, "auth." + key);
  const busy = status === "sending";

  return <>
    <h2>{label("resetPassword")}</h2>
    <form aria-busy={busy} onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !address.trim()) return;
      setStatus("sending");
      try {
        await onRequest(address.trim());
        setStatus("sent");
      } catch {
        setStatus("error");
      }
    }}>
      {showEmailPrompt && <p>{label("resetEmailPrompt")}</p>}
      <input type="email" aria-label={label(showEmailPrompt ? "email" : "registrationEmail")} placeholder={label(showEmailPrompt ? "email" : "registrationEmail")} autoComplete="email" value={address} disabled={busy} onChange={(event) => {
        setAddress(event.target.value);
        setStatus("idle");
      }} required autoFocus />
      {status === "sent" && <p role="status" className="df-auth-note">{label("resetEmailDesc")}</p>}
      {status === "error" && <p role="alert" className="df-auth-error">{label("resetEmailError")}</p>}
      <Button type="submit" variant="primary" className="df-auth-submit" pending={busy} disabled={!address.trim()}>
        {label(busy ? "processing" : status === "sent" ? "resendResetEmail" : "sendResetEmail")}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onBack}>{label("backToLogin")}</Button>
    </form>
  </>;
}
