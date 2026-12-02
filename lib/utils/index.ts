import { getClaim as sharedGetClaim } from "@kinde/js-utils";

export * from "@kinde/js-utils";

export const getClaim: ((
  keyName: "organizations",
  tokenType: "idToken",
) => Promise<{
  name: "organizations";
  value: { id: string; name: string }[] | undefined;
} | null>) &
  typeof sharedGetClaim = sharedGetClaim;
