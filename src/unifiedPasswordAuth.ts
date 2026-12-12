type PasswordAuthResult = { error: { code?: string; status?: number; message: string } | null };
type PasswordAuthOutcome<SignIn, SignUp> =
  | { kind: "signin"; result: SignIn }
  | { kind: "signup"; result: SignUp }
  | { kind: "confirmation" };

export async function submitPasswordAuth<SignIn extends PasswordAuthResult, SignUp extends PasswordAuthResult>(
  signIn: () => Promise<SignIn>, signUp: () => Promise<SignUp>,
): Promise<PasswordAuthOutcome<SignIn, SignUp>> {
  const login = await signIn();
  if (login.error?.code !== "invalid_credentials" || login.error.status !== 400) return { kind: "signin", result: login };
  // Auth enforces unique accounts. Do not look up emails or report whether one exists.
  const registration = await signUp();
  if (["user_already_exists", "email_exists"].includes(registration.error?.code || "")) return { kind: "confirmation" };
  return { kind: "signup", result: registration };
}
