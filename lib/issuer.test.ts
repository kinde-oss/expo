import { describe, expect, it } from "vitest";
import { issuerForDomain } from "./issuer";

describe("issuerForDomain", () => {
  it.each([
    ["https://example.kinde.com", "https://example.kinde.com"],
    ["https://example.kinde.com/", "https://example.kinde.com"],
    ["https://example.kinde.com//", "https://example.kinde.com"],
    ["HTTPS://Example.Kinde.com", "https://example.kinde.com"],
    ["https://auth.example.com:443", "https://auth.example.com"],
    ["https://auth.example.com:8443/", "https://auth.example.com:8443"],
    ["example.kinde.com/", "example.kinde.com"],
    ["custom:opaque/", "custom:opaque"],
  ])("derives the issuer for %s as %s", (domain, issuer) => {
    expect(issuerForDomain(domain)).toBe(issuer);
  });
});
