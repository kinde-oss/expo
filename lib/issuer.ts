/**
 * Returns the `iss` Kinde puts in tokens for a configured domain.
 *
 * Kinde sets `iss` to the origin of the host that served the request: the
 * Kinde subdomain (`https://<business>.kinde.com`) or the custom domain
 * (`https://auth.example.com`), with no trailing slash. Using the URL origin
 * drops trailing slashes and a default port and lowercases the scheme and
 * host, so these configuration differences don't reject valid tokens.
 */
export const issuerForDomain = (domain: string): string => {
  try {
    const { origin } = new URL(domain);
    if (origin !== "null") return origin;
  } catch {
    // Not an absolute URL: compare against the configured value as written.
  }
  return domain.replace(/\/+$/, "");
};
