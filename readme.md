# Kinde Expo SDK

[![CI](https://github.com/kinde-oss/expo/actions/workflows/ci.yml/badge.svg)](https://github.com/kinde-oss/expo/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/kinde-oss/expo/graph/badge.svg)](https://codecov.io/gh/kinde-oss/expo)

The Kinde Expo SDK allows developers to quickly and securely integrate a new or an existing Expo application into the Kinde platform.

You can also use the [Expo starter kit](https://github.com/kinde-starter-kits/expo-starter-kit) to get started.

## **Installation**

```bash
npx nypm add @kinde/expo
```

This package supports Expo SDK 56, 57 and 58.

It needs these Expo packages as peer dependencies. Install any your app does not already have:

```bash
npx expo install expo-auth-session expo-crypto expo-secure-store expo-web-browser
```

## **Environment variables**

The redirection URL is automatically computed using Expo Auth Session `makeRedirectUri` function. You can find more information in the [Expo Auth Session `makeRedirectUri` docs](https://docs.expo.dev/versions/latest/sdk/auth-session/#makeRedirectUri).

For native auth redirects in development builds or standalone apps, Expo Auth Session requires a configured app URI scheme (for example `expo.scheme` in `app.json`) or an explicit `redirectURL` passed to `login` / `register`.

On web, the provider completes pending auth sessions automatically, keeps access and ID tokens in memory, and uses browser `localStorage` only for refresh-token persistence when it is available. If browser storage is blocked, it falls back to an in-memory-only session.

## Integrate with your app

Setup the Kinde Provider in your App.js file.

```typescript
import { KindeAuthProvider } from '@kinde/expo';

export default function App() {
  return (
    <KindeAuthProvider config={{
       domain: "https://your-app.kinde.com", // Required
       clientId: "your-client-id", // Required
       // Optional (default: "openid profile email offline")
       scopes: "openid profile email offline",
     }}>
      <!-- Your application code -->
    </KindeAuthProvider>
  );
}
```

## Authentication Methods

Simple and flexible functions for register, login and logout are part of the `useKindeAuth` hook

```tsx
import { useKindeAuth } from "@kinde/expo";
import { Pressable, View, Text } from "react-native";

export default function Authentication() {
  const kinde = useKindeAuth();

  const handleSignUp = async () => {
    const token = await kinde.register({});
    if (token) {
      // User was authenticated
    }
  };

  const handleSignIn = async () => {
    const token = await kinde.login({});
    if (token) {
      // User was authenticated
    }
  };

  const handleLogout = async () => {
    await kinde.logout({ revokeToken: true });
  };

  return !kinde.isAuthenticated ? (
    <View>
      <Pressable onPress={handleSignIn}>
        <Text>Sign In</Text>
      </Pressable>
      <Pressable onPress={handleSignUp}>
        <Text>Sign Up</Text>
      </Pressable>
    </View>
  ) : (
    <Pressable onPress={handleLogout}>
      <Text>Logout</Text>
    </Pressable>
  );
}
```

## Step-up authentication

Step-up asks a signed-in user to verify again before a sensitive action, such as changing payout details. You say how strong the verification must be, how recent, or both.

```tsx
import {
  useKindeAuth,
  UnmetAuthenticationRequirementsError,
} from "@kinde/expo";
import { Pressable, Text } from "react-native";

export default function ApprovePayout() {
  const kinde = useKindeAuth();

  const handleApprove = async () => {
    const requirement = { acr: "mfa", maxAge: 300 } as const;

    // Skip the prompt if the session already meets the requirement
    if (!(await kinde.hasAuthenticationContext(requirement))) {
      try {
        const result = await kinde.stepUp(requirement);
        if (!result.success) {
          // Cancelled, timed out or failed: result.errorMessage says why
          return;
        }
      } catch (error) {
        if (error instanceof UnmetAuthenticationRequirementsError) {
          // The user can't meet this requirement. Don't retry the same request.
          return;
        }
        throw error;
      }
    }

    // Verified: continue with the sensitive action
  };

  return (
    <Pressable onPress={handleApprove}>
      <Text>Approve payout</Text>
    </Pressable>
  );
}
```

### Options

`stepUp` takes the same options as `login`, plus at least one of:

| Option   | Value              | Meaning                                                                                              |
| -------- | ------------------ | ---------------------------------------------------------------------------------------------------- |
| `acr`    | `"mfa"` or `"phr"` | Required level: multi-factor, or phishing-resistant (such as a passkey). `phr` also satisfies `mfa`. |
| `maxAge` | seconds            | How long ago the user may have last verified. `0` always asks for a new verification.                |

### Result and errors

- `stepUp` resolves with the same result as `login`: `{ success: true, accessToken, idToken }` or `{ success: false, errorMessage }`.
- It throws `UnmetAuthenticationRequirementsError` when Kinde can't collect the requested verification, and `LoginRequiredError` when the user has to sign in again. Both are exported from `@kinde/expo` and carry the requested `acr` and `maxAge`.
- A successful step-up also fires the `onEvent` callback with the `stepUp` event.

### Checking the current session

- `hasAuthenticationContext({ acr, maxAge })` resolves to `true` when the current session already meets the requirement.
- `getAuthenticationContext()` resolves to `{ acr, amr, authTime }` for the current session, or `null` when there is none.
- `isStepUpSupported()` resolves to `false` when your Kinde domain doesn't support step-up. In that case Kinde ignores `acr` and `maxAge`, so check it before relying on step-up.

### Web

On web, `stepUp` opens the verification in a popup window. Call it directly from a press or click handler so the browser doesn't block the popup. If it is blocked, or a verification is already open, `stepUp` resolves with `success: false`.

## Using Utility Functions

All utility functions from `@kinde/js-utils` are available through `@kinde/expo/utils` and also through the `useKindeAuth` hook. This allows you to use these utilities directly in your Expo application.

```tsx
import { getUserProfile, getFlag, getRoles } from "@kinde/expo/utils";

// Example usage
const checkUserProfile = async () => {
  const profile = await getUserProfile();
  console.log("User profile:", profile);
};
```

Common utility functions include:

- `getUserProfile` - Get the current user's profile
- `getFlag` - Check feature flag values
- `getRoles` - Get the current user's roles
- `getCurrentOrganization` - Get the current organization
- `getUserOrganizations` - Get all organizations the user belongs to
- `getPermission` - get a single permission value
- `getPermissions` - get all user permissions
- `getClaim` - Get a specific claim from the token
- `getClaims` - Get all claims from the token
- `refreshToken` - Manually refresh the access token

## Contributing

If you'd like to contribute to this project, please follow these steps:

1. Fork the repository.
2. Create a new branch.
3. Make your changes.
4. Submit a pull request.

## License

By contributing to Kinde, you agree that your contributions will be licensed under its MIT License.
