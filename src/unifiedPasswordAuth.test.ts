import { describe, expect, it, vi } from "vitest";
import { submitPasswordAuth } from "./unifiedPasswordAuth";

const invalid = { error: { code: "invalid_credentials", status: 400, message: "Invalid login credentials" } };
const registered = { error: null, data: { session: null } };
describe("the unified password form", () => {
  it("signs in normally without attempting to register", async () => {
    const signUp = vi.fn(async () => registered);
    const login = { error: null, data: { session: {} } };
    expect(await submitPasswordAuth(async () => login, signUp)).toEqual({ kind: "signin", result: login });
    expect(signUp).not.toHaveBeenCalled();
  });
  it("lets Auth create an account only when the email is unused", async () => {
    const signUp = vi.fn(async () => registered);
    expect(await submitPasswordAuth(async () => invalid, signUp)).toEqual({ kind: "signup", result: registered });
    expect(signUp).toHaveBeenCalledOnce();
  });
  it("treats a concrete duplicate as email verification guidance without overwriting the account", async () => {
    const duplicate = { error: { code: "user_already_exists", status: 422, message: "Already exists" } };
    expect(await submitPasswordAuth(async () => invalid, async () => duplicate)).toEqual({ kind: "confirmation" });
  });
  it("does not attempt signup on quota failure, unconfirmed email, or a rate limit", async () => {
    for (const [code, status] of [["exceed_egress_quota", 402], ["email_not_confirmed", 400], ["over_request_rate_limit", 429]] as const) {
      const signUp = vi.fn(async () => registered);
      const login = { error: { code, status, message: code } };
      expect(await submitPasswordAuth(async () => login, signUp)).toEqual({ kind: "signin", result: login });
      expect(signUp).not.toHaveBeenCalled();
    }
  });
});
