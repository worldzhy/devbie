import { isSafeInternalPath } from "@/fewbie/framework/security/safe-path";

/** Cookie the backend sets on the OAuth callback with the hash's proof value. */
export const OAUTH_PROOF_COOKIE = "oauthCallbackProof";

export type OAuthCallbackResult =
  | {
      status: "verified";
      token: string | null;
      totpToken: string | null;
      expiresIn: number | undefined;
      redirectUrl: string;
    }
  | { status: "unverified" };

function readCookie(cookieHeader: string, name: string): string | null {
  for (const entry of cookieHeader.split(";")) {
    const separator = entry.indexOf("=");
    if (separator === -1) continue;
    if (entry.slice(0, separator).trim() !== name) continue;
    const raw = entry.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** Verify the browser's single-use proof and parse the host session hash. */
export function parseOAuthCallback(hash: string, cookieHeader: string, defaultRedirect: string): OAuthCallbackResult {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const proof = params.get("proof");
  const cookieProof = readCookie(cookieHeader, OAUTH_PROOF_COOKIE);
  if (!proof || !cookieProof || proof !== cookieProof) return { status: "unverified" };

  const parsedExpiresIn = Number(params.get("expiresIn"));
  const expiresIn = Number.isFinite(parsedExpiresIn) && parsedExpiresIn > 0 ? parsedExpiresIn : undefined;
  const redirectUrl = params.get("redirectUrl");

  return {
    status: "verified",
    token: params.get("token"),
    totpToken: params.get("totpToken"),
    expiresIn,
    redirectUrl: isSafeInternalPath(redirectUrl) ? redirectUrl : defaultRedirect,
  };
}

/** Expire the single-use proof cookie once a host session has been established. */
export function clearOAuthProofCookie(): void {
  document.cookie = `${OAUTH_PROOF_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}
