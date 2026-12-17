import * as React from "react";
import type {
  AuthError,
  AuthRequestConfig,
  AuthRequestPromptOptions,
  AuthSessionResult,
  TokenResponse,
} from "expo-auth-session";
import {
  StorageKeys,
  type AuthenticationContext,
  type AuthenticationContextRequirement,
  type LoginMethodParams,
  type SessionManager,
} from "@kinde/js-utils";
import { jwtDecoder } from "@kinde/jwt-decoder";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KindeAuthProvider } from "./KindeAuthProvider";
import type { StepUpOptions, UserProfile } from "./types";
import type { KindeAuthHook } from "./useKindeAuth";

type ProviderCallbacks = NonNullable<
  Parameters<typeof KindeAuthProvider>[0]["callbacks"]
>;

const authSuccessResult = (
  params: Record<string, string> = { code: "authorization-code" },
): AuthSessionResult => ({
  type: "success",
  params,
  url: `kinde://redirect?code=${params.code ?? ""}`,
  errorCode: null,
  authentication: null,
});

const authOAuthErrorResult = (
  code: string,
  params: Record<string, string> = {},
): AuthSessionResult => {
  const callbackParams = {
    error: code,
    error_description: "Extra verification could not be completed",
    state: "expo-state",
    ...params,
  };
  const error: AuthError = Object.assign(
    new Error(callbackParams.error_description),
    {
      name: "AuthError",
      code,
      description: callbackParams.error_description,
      params: callbackParams,
      state: callbackParams.state,
    },
  );

  return {
    type: "error",
    error,
    params: callbackParams,
    url: `kinde://redirect?${new URLSearchParams(callbackParams)}`,
    errorCode: null,
    authentication: null,
  };
};

const userCancelledAuthResult = (): AuthSessionResult => ({
  type: "cancel",
});

const GENERATED_STEP_UP_NONCE = "2e53b83c-a7ad-4d7f-a83c-df251f9f721e";

const mocked = vi.hoisted(() => ({
  authRequest: vi.fn(),
  clearInsecureStorage: vi.fn(),
  clearRefreshTimer: vi.fn(),
  setIsAuthenticated: vi.fn(),
  getAuthenticationContext: vi.fn(
    async (_domain: string): Promise<AuthenticationContext | null> => null,
  ),
  getAuthRequestConfigAsync: vi.fn(async () => ({
    state: "expo-state",
    codeChallenge: "expo-challenge",
    codeChallengeMethod: "S256" as const,
  })),
  hasAuthenticationContext: vi.fn(
    async (_requirement: AuthenticationContextRequirement, _domain: string) =>
      false,
  ),
  isStepUpSupported: vi.fn(async (_domain: string) => true),
  stepUp: vi.fn(async (_domain: string, _options: unknown) => ({
    url: new URL(
      "https://example.kinde.com/oauth2/auth?acr_values=mfa&state=expo-state",
    ),
    state: "expo-state",
    nonce: "shared-nonce",
    codeChallenge: "expo-challenge",
    codeVerifier: "shared-verifier",
  })),
  exchangeCodeAsync: vi.fn(
    async (): Promise<
      Partial<Pick<TokenResponse, "accessToken" | "idToken" | "refreshToken">>
    > => ({
      accessToken: "access-token",
      idToken: "id-token",
    }),
  ),
  getInsecureStorage: vi.fn<() => SessionManager | null>(() => null),
  getUserProfile: vi.fn(async (): Promise<UserProfile | null> => null),
  makeRedirectUri: vi.fn(() => "kinde://redirect"),
  mapLoginMethodParamsForUrl: vi.fn(
    (_options: Partial<LoginMethodParams>) => ({}),
  ),
  maybeCompleteAuthSession: vi.fn(),
  randomUUID: vi.fn(() => GENERATED_STEP_UP_NONCE),
  promptAsync: vi.fn(
    async (
      _discovery: unknown,
      _options: AuthRequestPromptOptions,
    ): Promise<AuthSessionResult> => authSuccessResult(),
  ),
  openAuthSessionAsync: vi.fn(async (url: string) => ({
    type: "success" as const,
    url,
  })),
  removeSessionItem: vi.fn(async () => undefined),
  refreshToken: vi.fn(async () => ({ success: false })),
  revokeAsync: vi.fn(async () => true),
  setInsecureStorage: vi.fn(),
  setRefreshTimer: vi.fn(),
  storageSettings: { useInsecureForRefreshToken: false },
  validateToken: vi.fn(async () => ({ valid: true })),
}));

const SWITCH_ORG_SILENT_AUTH_TIMEOUT_MS = 30_000;
const SWITCH_ORG_SILENT_AUTH_TIMEOUT_MESSAGE =
  "Organization switch timed out waiting for silent authentication. Your identity provider session may be stale.";

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");

  return {
    ...actual,
    useCallback: vi.fn((callback) => callback),
    useContext: vi.fn(),
    useEffect: vi.fn(),
    useMemo: vi.fn((factory) => factory()),
    useRef: vi.fn((initialValue) => ({ current: initialValue })),
    useState: vi.fn(),
  };
});

vi.mock("expo-auth-session", () => ({
  AuthRequest: class {
    state = "expo-state";
    url: string | null = null;
    codeVerifier: string | undefined;

    constructor(private readonly config: AuthRequestConfig) {
      mocked.authRequest(config);
    }

    async makeAuthUrlAsync({
      authorizationEndpoint,
    }: {
      authorizationEndpoint: string;
    }) {
      const params = new URLSearchParams({
        ...this.config.extraParams,
        client_id: this.config.clientId,
        redirect_uri: this.config.redirectUri,
        response_type: this.config.responseType ?? "code",
        state: this.state,
        code_challenge: "expo-challenge",
        code_challenge_method: "S256",
      });
      if (this.config.scopes?.length) {
        params.set("scope", this.config.scopes.join(" "));
      }
      this.url = `${authorizationEndpoint}?${params}`;
      return this.url;
    }

    async getAuthRequestConfigAsync() {
      this.codeVerifier = "expo-verifier";
      return mocked.getAuthRequestConfigAsync();
    }

    async promptAsync(
      discovery: { authorizationEndpoint: string },
      options: AuthRequestPromptOptions,
    ) {
      if (!options.url && !this.url) {
        await this.makeAuthUrlAsync(discovery);
      }
      return mocked.promptAsync(discovery, options);
    }
  },
  exchangeCodeAsync: mocked.exchangeCodeAsync,
  makeRedirectUri: mocked.makeRedirectUri,
  revokeAsync: mocked.revokeAsync,
  TokenTypeHint: {
    AccessToken: "access_token",
    RefreshToken: "refresh_token",
  },
}));

vi.mock("expo-crypto", () => ({ randomUUID: mocked.randomUUID }));

vi.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: mocked.maybeCompleteAuthSession,
  openAuthSessionAsync: mocked.openAuthSessionAsync,
  openBrowserAsync: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: {
    OS: "web",
  },
}));

vi.mock("@kinde/jwt-validator", () => ({
  validateToken: mocked.validateToken,
}));

vi.mock("@kinde/jwt-decoder", () => ({
  jwtDecoder: vi.fn(() => ({
    nonce: GENERATED_STEP_UP_NONCE,
    acr: "mfa",
    auth_time: Math.floor(Date.now() / 1000),
  })),
}));

vi.mock("base-64", () => ({
  decode: vi.fn((value: string) => value),
  encode: vi.fn((value: string) => value),
}));

vi.mock("./storage/ExpoSecureStore", () => ({
  ExpoSecureStore: vi.fn(
    class {
      async getSessionItem() {
        return null;
      }

      async removeItems() {}

      async setSessionItem() {}
    },
  ),
}));

vi.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    async getItemAsync(key: string) {
      return values.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      values.set(key, value);
    },
    async deleteItemAsync(key: string) {
      values.delete(key);
    },
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY",
  };
});

vi.mock("@kinde/js-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@kinde/js-utils")>();

  return {
    UnmetAuthenticationRequirementsError:
      actual.UnmetAuthenticationRequirementsError,
    LoginRequiredError: actual.LoginRequiredError,
    PortalPage: {
      profile: "profile",
    },
    PromptTypes: {
      create: "create",
      login: "login",
      none: "none",
    },
    RefreshType: {
      cookie: 1,
      refreshToken: 0,
    },
    StorageKeys: actual.StorageKeys,
    generatePortalUrl: vi.fn(async () => ({
      url: new URL("https://example.com"),
    })),
    getAuthenticationContext: mocked.getAuthenticationContext,
    hasAuthenticationContext: mocked.hasAuthenticationContext,
    isStepUpSupported: mocked.isStepUpSupported,
    stepUp: mocked.stepUp,
    getClaim: vi.fn(),
    getClaims: vi.fn(),
    getCurrentOrganization: vi.fn(),
    getFlag: vi.fn(),
    getInsecureStorage: mocked.getInsecureStorage,
    getPermission: vi.fn(),
    getPermissions: vi.fn(),
    getRoles: vi.fn(),
    getUserOrganizations: vi.fn(),
    getUserProfile: mocked.getUserProfile,
    mapLoginMethodParamsForUrl: mocked.mapLoginMethodParamsForUrl,
    LocalStorage: class {},
    MemoryStorage: class {},
    refreshToken: mocked.refreshToken,
    clearInsecureStorage: mocked.clearInsecureStorage,
    clearRefreshTimer: mocked.clearRefreshTimer,
    setActiveStorage: vi.fn(),
    setInsecureStorage: mocked.setInsecureStorage,
    setRefreshTimer: mocked.setRefreshTimer,
    SessionBase: actual.SessionBase,
    splitString: actual.splitString,
    storageSettings: Object.assign(mocked.storageSettings, {
      keyPrefix: actual.storageSettings.keyPrefix,
      maxLength: actual.storageSettings.maxLength,
    }),
    withTokenSessionLock: vi.fn(actual.withTokenSessionLock),
  };
});

const configureProviderState = (
  storage: Pick<
    SessionManager,
    "getSessionItem" | "removeSessionItem" | "removeItems" | "setSessionItem"
  >,
  isAuthenticated = false,
) => {
  const useStateMock = React.useState as unknown as ReturnType<typeof vi.fn>;

  useStateMock.mockReset();
  useStateMock
    .mockImplementationOnce(() => [isAuthenticated, mocked.setIsAuthenticated])
    .mockImplementationOnce(() => [true, vi.fn()])
    .mockImplementationOnce(() => [storage, vi.fn()])
    .mockImplementationOnce(() => [true, vi.fn()]);
};

const mockUser: UserProfile = {
  id: "user-1",
  email: "test@example.com",
};

const createStorage = () => ({
  getSessionItem: vi.fn<(key: StorageKeys) => Promise<string | null>>(
    async () => null,
  ),
  removeSessionItem: vi.fn<(key: StorageKeys) => Promise<void>>(
    async () => undefined,
  ),
  removeItems: vi.fn<(...keys: StorageKeys[]) => Promise<void>>(
    async () => undefined,
  ),
  setSessionItem: vi.fn<(key: StorageKeys, value: unknown) => Promise<void>>(
    async () => undefined,
  ),
});

const createProvider = async (
  callbacks?: {
    onError?: ReturnType<typeof vi.fn>;
    onEvent?: ReturnType<typeof vi.fn>;
    onSuccess?: ReturnType<typeof vi.fn>;
  },
  config: Partial<Parameters<typeof KindeAuthProvider>[0]["config"]> = {},
  { isAuthenticated = false }: { isAuthenticated?: boolean } = {},
) => {
  const storage = createStorage();

  configureProviderState(storage, isAuthenticated);

  const { KindeAuthProvider } = await import("./KindeAuthProvider");
  const providerElement = KindeAuthProvider({
    callbacks: callbacks as ProviderCallbacks | undefined,
    children: null,
    config: {
      clientId: "client-id",
      domain: "https://example.kinde.com",
      ...config,
    },
  });
  const auth = (providerElement as { props: { value: KindeAuthHook } }).props
    .value;

  return {
    storage,
    auth,
    switchOrg: auth.switchOrg,
  };
};

describe("KindeAuthProvider Expo SDK 56 migration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
    mocked.getInsecureStorage.mockReturnValue(null);
    mocked.storageSettings.useInsecureForRefreshToken = false;
  });

  it("completes pending web auth sessions when the module loads", async () => {
    vi.stubGlobal("window", {});

    await import("./KindeAuthProvider");

    expect(mocked.maybeCompleteAuthSession).toHaveBeenCalledTimes(1);
  });

  it("skips pending web auth completion during import when no browser window exists", async () => {
    await import("./KindeAuthProvider");

    expect(mocked.maybeCompleteAuthSession).not.toHaveBeenCalled();
  });

  it("uses Expo-managed redirect inference instead of a manual native flag", async () => {
    const storage = {
      getSessionItem: vi.fn(async () => null),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");

    KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
      },
    });

    expect(mocked.makeRedirectUri).toHaveBeenCalledTimes(1);
    expect(mocked.makeRedirectUri).toHaveBeenCalledWith();
  });

  it("does not schedule token refreshes when the code exchange omits a refresh token", async () => {
    const storage = {
      getSessionItem: vi.fn(async () => null),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
      },
    });

    const login = (
      providerElement as {
        props: { value: { login: (args?: unknown) => Promise<unknown> } };
      }
    ).props.value.login;

    await login();

    expect(storage.setSessionItem).toHaveBeenCalledTimes(2);
    expect(storage.setSessionItem).not.toHaveBeenCalledWith(
      StorageKeys.refreshToken,
      expect.anything(),
    );
    expect(storage.removeSessionItem).toHaveBeenCalledWith(
      StorageKeys.refreshToken,
    );
    expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
  });

  it("forwards config.browserOptions to the login auth session", async () => {
    const storage = {
      getSessionItem: vi.fn(async () => null),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
        browserOptions: { preferEphemeralSession: true },
      },
    });

    const login = (
      providerElement as {
        props: { value: { login: (args?: unknown) => Promise<unknown> } };
      }
    ).props.value.login;

    await login();

    expect(mocked.promptAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        authorizationEndpoint: "https://example.kinde.com/oauth2/auth",
      }),
      expect.objectContaining({
        showInRecents: true,
        preferEphemeralSession: true,
      }),
    );
  });

  it("revokes tokens and performs hosted logout when revokeToken is requested", async () => {
    const storage = {
      getSessionItem: vi.fn(async (key: string) => {
        if (key === StorageKeys.accessToken) return "access-token";
        if (key === StorageKeys.refreshToken) return "refresh-token";
        return null;
      }),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
      },
    });

    const logout = (
      providerElement as {
        props: {
          value: {
            logout: (args?: unknown) => Promise<unknown>;
          };
        };
      }
    ).props.value.logout;

    await logout({ revokeToken: true });

    const logoutUrl = new URL(mocked.openAuthSessionAsync.mock.calls[0][0]);

    // Verify token revocation was called for both access and refresh tokens
    expect(mocked.revokeAsync).toHaveBeenCalledTimes(2);
    expect(mocked.revokeAsync).toHaveBeenCalledWith(
      {
        clientId: "client-id",
        token: "access-token",
        tokenTypeHint: "access_token",
      },
      expect.any(Object),
    );
    expect(mocked.revokeAsync).toHaveBeenCalledWith(
      {
        clientId: "client-id",
        token: "refresh-token",
        tokenTypeHint: "refresh_token",
      },
      expect.any(Object),
    );

    // Verify hosted logout was still called correctly
    expect(logoutUrl.origin + logoutUrl.pathname).toBe(
      "https://example.kinde.com/logout",
    );
    expect(logoutUrl.searchParams.get("redirect")).toBe("kinde://redirect");
    expect(mocked.openAuthSessionAsync).toHaveBeenCalledWith(
      expect.any(String),
      "kinde://redirect",
      {},
    );
  });

  it("forwards config.browserOptions to the hosted logout auth session", async () => {
    const storage = {
      getSessionItem: vi.fn(async (key: string) =>
        key === StorageKeys.accessToken ? "access-token" : null,
      ),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
        browserOptions: { preferEphemeralSession: true },
      },
    });

    const logout = (
      providerElement as {
        props: {
          value: {
            logout: (args?: unknown) => Promise<unknown>;
          };
        };
      }
    ).props.value.logout;

    await logout();

    expect(mocked.openAuthSessionAsync).toHaveBeenCalledWith(
      expect.any(String),
      "kinde://redirect",
      { preferEphemeralSession: true },
    );
  });

  it("lets a per-call browserOptions override the login default", async () => {
    const storage = createStorage();

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
        browserOptions: { preferEphemeralSession: false },
      },
    });

    const login = (
      providerElement as {
        props: {
          value: {
            login: (
              options?: unknown,
              browserOptions?: unknown,
            ) => Promise<unknown>;
          };
        };
      }
    ).props.value.login;

    await login({}, { preferEphemeralSession: true });

    expect(mocked.promptAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        authorizationEndpoint: "https://example.kinde.com/oauth2/auth",
      }),
      expect.objectContaining({ preferEphemeralSession: true }),
    );
  });

  it("forwards a per-call browserOptions from register", async () => {
    const storage = createStorage();

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
      },
    });

    const register = (
      providerElement as {
        props: {
          value: {
            register: (
              options?: unknown,
              browserOptions?: unknown,
            ) => Promise<unknown>;
          };
        };
      }
    ).props.value.register;

    await register({}, { preferEphemeralSession: true });

    expect(mocked.promptAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        authorizationEndpoint: "https://example.kinde.com/oauth2/auth",
      }),
      expect.objectContaining({ preferEphemeralSession: true }),
    );
  });

  it("lets a per-call browserOptions override the logout default", async () => {
    const storage = {
      getSessionItem: vi.fn(async (key: string) =>
        key === StorageKeys.accessToken ? "access-token" : null,
      ),
      removeSessionItem: vi.fn(async () => undefined),
      removeItems: vi.fn(async () => undefined),
      setSessionItem: vi.fn(async () => undefined),
    };

    configureProviderState(storage);

    const { KindeAuthProvider } = await import("./KindeAuthProvider");
    const providerElement = KindeAuthProvider({
      callbacks: undefined,
      children: null,
      config: {
        clientId: "client-id",
        domain: "https://example.kinde.com",
        browserOptions: { preferEphemeralSession: false },
      },
    });

    const logout = (
      providerElement as {
        props: {
          value: {
            logout: (
              options?: unknown,
              browserOptions?: unknown,
            ) => Promise<unknown>;
          };
        };
      }
    ).props.value.logout;

    await logout({}, { preferEphemeralSession: true });

    expect(mocked.openAuthSessionAsync).toHaveBeenCalledWith(
      expect.any(String),
      "kinde://redirect",
      { preferEphemeralSession: true },
    );
  });
});

describe("KindeAuthProvider step-up consumer API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mocked.getInsecureStorage.mockReturnValue(null);
    mocked.storageSettings.useInsecureForRefreshToken = false;
    mocked.getUserProfile.mockResolvedValue(mockUser);
    mocked.promptAsync.mockResolvedValue(authSuccessResult());
    mocked.getAuthenticationContext.mockResolvedValue(null);
    mocked.hasAuthenticationContext.mockResolvedValue(false);
    mocked.isStepUpSupported.mockResolvedValue(true);
  });

  it("exposes step-up and authentication-context methods through useKindeAuth", async () => {
    const { auth } = await createProvider();
    const { KindeAuthContext } = await import("./KindeAuthProvider");
    const { useKindeAuth } = await import("./useKindeAuth");
    vi.mocked(React.useContext).mockReturnValue(auth);

    expect(useKindeAuth()).toBe(auth);
    expect(React.useContext).toHaveBeenCalledWith(KindeAuthContext);
    expect(auth).toEqual(
      expect.objectContaining({
        stepUp: expect.any(Function),
        getAuthenticationContext: expect.any(Function),
        hasAuthenticationContext: expect.any(Function),
        isStepUpSupported: expect.any(Function),
      }),
    );
  });

  it("reads authentication context for the configured provider domain", async () => {
    const domain = "https://tenant.kinde.com";
    const context: AuthenticationContext = {
      acr: "mfa",
      amr: ["pwd", "otp"],
      authTime: 1_700_000_000,
    };
    mocked.getAuthenticationContext.mockResolvedValueOnce(context);
    const { auth } = await createProvider(undefined, { domain });

    await expect(auth.getAuthenticationContext()).resolves.toBe(context);

    expect(mocked.getAuthenticationContext).toHaveBeenCalledTimes(1);
    expect(mocked.getAuthenticationContext).toHaveBeenCalledWith(domain);
  });

  it("forwards the authentication-context requirement and configured domain", async () => {
    const domain = "https://tenant.kinde.com";
    const requirement: AuthenticationContextRequirement = {
      acr: "phr",
      maxAge: 0,
    };
    mocked.hasAuthenticationContext.mockResolvedValueOnce(true);
    const { auth } = await createProvider(undefined, { domain });

    await expect(auth.hasAuthenticationContext(requirement)).resolves.toBe(
      true,
    );
    expect(mocked.hasAuthenticationContext).toHaveBeenCalledWith(
      requirement,
      domain,
    );
  });

  it("discards authentication context reads that finish after logout", async () => {
    const { auth } = await createProvider(
      undefined,
      {},
      { isAuthenticated: true },
    );
    const requirement = { acr: "mfa", maxAge: 300 } as const;
    const oldContext: AuthenticationContext = {
      acr: "mfa",
      amr: ["pwd", "totp"],
      authTime: Math.floor(Date.now() / 1000) - 30,
    };
    let finishReads!: () => void;
    const discovery = new Promise<void>((resolve) => {
      finishReads = resolve;
    });
    mocked.getAuthenticationContext.mockImplementationOnce(async () => {
      await discovery;
      return oldContext;
    });
    mocked.hasAuthenticationContext.mockImplementationOnce(async () => {
      await discovery;
      return true;
    });

    const context = auth.getAuthenticationContext();
    let matches: Promise<boolean>;
    try {
      await vi.waitFor(() =>
        expect(mocked.getAuthenticationContext).toHaveBeenCalledOnce(),
      );
      matches = auth.hasAuthenticationContext(requirement);
      await vi.waitFor(() =>
        expect(mocked.hasAuthenticationContext).toHaveBeenCalledOnce(),
      );
      await expect(auth.logout()).resolves.toEqual({ success: true });
    } finally {
      finishReads();
    }

    await expect(Promise.all([context, matches])).resolves.toEqual([
      null,
      false,
    ]);
  });

  it("checks step-up support for the configured provider domain", async () => {
    const domain = "https://tenant.kinde.com";
    mocked.isStepUpSupported.mockResolvedValueOnce(false);
    const { auth } = await createProvider(undefined, { domain });

    await expect(auth.isStepUpSupported()).resolves.toBe(false);
    expect(mocked.isStepUpSupported).toHaveBeenCalledWith(domain);
  });

  it("warms web step-up discovery before the first click", async () => {
    const domain = "https://slow-discovery.kinde.test";
    const { isStepUpSupported, stepUp } =
      await vi.importActual<typeof import("@kinde/js-utils")>(
        "@kinde/js-utils",
      );
    let finishDiscovery!: (response: Response) => void;
    const discovery = new Promise<Response>((resolve) => {
      finishDiscovery = resolve;
    });
    const discoveryResponse = Response.json({ acr_values_supported: ["mfa"] });
    const fetchDiscovery = vi.fn(() => discovery);
    vi.stubGlobal("fetch", fetchDiscovery);

    try {
      mocked.isStepUpSupported.mockImplementation(isStepUpSupported);
      vi.mocked(React.useEffect).mockImplementationOnce((effect) => {
        effect();
      });
      const { auth } = await createProvider(undefined, { domain });
      expect(fetchDiscovery).toHaveBeenCalledTimes(1);
      expect(mocked.promptAsync).not.toHaveBeenCalled();

      const ready = auth.isStepUpSupported();
      finishDiscovery(discoveryResponse);
      await expect(ready).resolves.toBe(true);

      mocked.stepUp.mockImplementationOnce((issuer, options) =>
        stepUp(issuer, options as Parameters<typeof stepUp>[1]),
      );
      mocked.promptAsync.mockResolvedValueOnce(userCancelledAuthResult());
      await auth.stepUp({ acr: "mfa" });

      expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
      expect(fetchDiscovery).toHaveBeenCalledTimes(1);
    } finally {
      finishDiscovery(discoveryResponse);
      mocked.isStepUpSupported.mockReset();
      vi.unstubAllGlobals();
    }
  });

  it("builds the step-up URL with provider settings and Expo state, nonce, and PKCE", async () => {
    const { auth } = await createProvider(undefined, {
      domain: "https://tenant.kinde.com",
      clientId: "step-up-client",
      scopes: "openid profile email",
    });
    const options: StepUpOptions = {
      acr: "phr",
      maxAge: 0,
      redirectURL: "kinde://step-up",
      orgCode: "org_abc",
      scope: ["email"] as LoginMethodParams["scope"],
      hasSuccessPage: false,
    };

    await auth.stepUp(options);

    expect(mocked.authRequest).toHaveBeenCalledTimes(1);
    expect(mocked.authRequest).toHaveBeenCalledWith({
      clientId: "step-up-client",
      redirectUri: "kinde://step-up",
      scopes: ["openid", "profile", "email"],
      extraParams: { has_success_page: "true" },
    });
    expect(mocked.getAuthRequestConfigAsync).toHaveBeenCalledTimes(1);
    expect(mocked.randomUUID).toHaveBeenCalledTimes(1);
    expect(mocked.stepUp).toHaveBeenCalledTimes(1);
    expect(mocked.stepUp).toHaveBeenCalledWith("https://tenant.kinde.com", {
      ...options,
      clientId: "step-up-client",
      scope: ["openid", "profile", "email"],
      hasSuccessPage: true,
      state: "expo-state",
      nonce: GENERATED_STEP_UP_NONCE,
      codeChallenge: "expo-challenge",
      codeChallengeMethod: "S256",
    });
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenCalledTimes(1);
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenCalledWith({
      maxAge: 0,
      redirectURL: "kinde://step-up",
      orgCode: "org_abc",
      scope: ["email"],
      hasSuccessPage: false,
    });
  });

  it("preserves default scopes over per-call scopes when none are configured", async () => {
    const { auth } = await createProvider();
    const expectedScopes = ["openid", "profile", "email", "offline"];

    await auth.stepUp({
      acr: "mfa",
      scope: ["email"] as LoginMethodParams["scope"],
    });

    expect(mocked.authRequest).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: expectedScopes }),
    );
    expect(mocked.stepUp).toHaveBeenCalledWith(
      "https://example.kinde.com",
      expect.objectContaining({ scope: expectedScopes }),
    );
  });

  it("preserves step-up parameters but uses Expo's request fields in the browser URL", async () => {
    const { auth } = await createProvider();
    const authorizationEndpoint = "https://example.kinde.com/oauth2/auth";
    const redirectUri = "kinde://step-up/";
    const sharedParams = new URLSearchParams({
      client_id: "previous-client",
      redirect_uri: "kinde://previous",
      response_type: "token",
      state: "previous-state",
      code_challenge: "previous-challenge",
      code_challenge_method: "plain",
      scope: "email",
      has_success_page: "false",
      acr_values: "mfa",
      max_age: "0",
      lang: "fr",
    });
    mocked.stepUp.mockResolvedValueOnce({
      url: new URL(`${authorizationEndpoint}?${sharedParams}`),
      state: "previous-state",
      nonce: "shared-nonce",
      codeChallenge: "previous-challenge",
      codeVerifier: "shared-verifier",
    });

    await expect(
      auth.stepUp({ acr: "mfa", maxAge: 0, redirectURL: redirectUri }),
    ).resolves.toEqual({
      success: true,
      accessToken: "access-token",
      idToken: "id-token",
    });

    expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
    const [discovery, options] = mocked.promptAsync.mock.calls[0];
    expect(discovery).toEqual({ authorizationEndpoint });
    expect(options).toMatchObject({
      showInRecents: true,
      url: expect.any(String),
    });
    const browserUrl = new URL(options.url!);
    expect(Object.fromEntries(browserUrl.searchParams)).toEqual({
      client_id: "client-id",
      redirect_uri: redirectUri,
      response_type: "code",
      state: "expo-state",
      nonce: GENERATED_STEP_UP_NONCE,
      code_challenge: "expo-challenge",
      code_challenge_method: "S256",
      scope: "openid profile email offline",
      has_success_page: "true",
      acr_values: "mfa",
      max_age: "0",
      lang: "fr",
    });
    expect(mocked.exchangeCodeAsync).toHaveBeenCalledTimes(1);
    expect(mocked.exchangeCodeAsync).toHaveBeenCalledWith(
      {
        clientId: "client-id",
        code: "authorization-code",
        redirectUri,
        extraParams: { code_verifier: "expo-verifier" },
      },
      { tokenEndpoint: "https://example.kinde.com/oauth2/token" },
    );
    expect(mocked.stepUp.mock.calls[0]?.[1]).not.toHaveProperty("prompt");
    expect(
      mocked.mapLoginMethodParamsForUrl.mock.calls[0]?.[0],
    ).not.toHaveProperty("prompt");
  });

  it("merges per-call browser options over step-up defaults without dropping other configured options", async () => {
    const { auth } = await createProvider(undefined, {
      browserOptions: { preferEphemeralSession: true, showInRecents: false },
    });

    await auth.stepUp({ maxAge: 0 }, { preferEphemeralSession: false });

    expect(mocked.promptAsync).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        preferEphemeralSession: false,
        showInRecents: false,
        url: expect.any(String),
      }),
    );
  });

  it("fires success callbacks and the stepUp event exactly once", async () => {
    const onSuccess = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();
    const { auth } = await createProvider({ onSuccess, onEvent, onError });

    const result = await auth.stepUp({ acr: "mfa" });

    expect(result).toEqual({
      success: true,
      accessToken: "access-token",
      idToken: "id-token",
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(mockUser, {}, auth);
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith("stepUp", result, auth);
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([{}, { acrValues: ["mfa", "phr"] }, { acr: null, maxAge: null }])(
    "rejects missing acr and maxAge before creating a request: %j",
    async (options) => {
      const { auth } = await createProvider();

      await expect(
        auth.stepUp(options as unknown as StepUpOptions),
      ).rejects.toThrow("stepUp requires acr or maxAge.");

      expect(mocked.authRequest).not.toHaveBeenCalled();
      expect(mocked.getAuthRequestConfigAsync).not.toHaveBeenCalled();
      expect(mocked.stepUp).not.toHaveBeenCalled();
      expect(mocked.promptAsync).not.toHaveBeenCalled();
      expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
    },
  );

  it("propagates a shared builder rejection before opening a browser", async () => {
    const error = new Error("OpenID discovery failed");
    mocked.stepUp.mockRejectedValueOnce(error);
    const { auth } = await createProvider();

    await expect(auth.stepUp({ acr: "mfa" })).rejects.toBe(error);

    expect(mocked.promptAsync).not.toHaveBeenCalled();
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it("propagates Expo request-config rejection before building a URL or opening a browser", async () => {
    const error = new Error("Expo request configuration failed");
    mocked.getAuthRequestConfigAsync.mockRejectedValueOnce(error);
    const { auth } = await createProvider();

    await expect(auth.stepUp({ acr: "mfa" })).rejects.toBe(error);

    expect(mocked.stepUp).not.toHaveBeenCalled();
    expect(mocked.promptAsync).not.toHaveBeenCalled();
    expect(mocked.openAuthSessionAsync).not.toHaveBeenCalled();
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it.each(["login", "register"] as const)(
    "leaves ordinary %s request initialization and code exchange unchanged",
    async (method) => {
      const { auth } = await createProvider();

      await expect(auth[method]()).resolves.toEqual({
        success: true,
        accessToken: "access-token",
        idToken: "id-token",
      });

      expect(mocked.getAuthRequestConfigAsync).not.toHaveBeenCalled();
      expect(mocked.randomUUID).not.toHaveBeenCalled();
      expect(mocked.stepUp).not.toHaveBeenCalled();
      expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
      expect(mocked.promptAsync).toHaveBeenCalledWith(
        { authorizationEndpoint: "https://example.kinde.com/oauth2/auth" },
        { showInRecents: true },
      );
      expect(mocked.exchangeCodeAsync).toHaveBeenCalledWith(
        {
          clientId: "client-id",
          code: "authorization-code",
          redirectUri: "kinde://redirect",
          extraParams: undefined,
        },
        { tokenEndpoint: "https://example.kinde.com/oauth2/token" },
      );
    },
  );
});

describe("KindeAuthProvider token session lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubGlobal("navigator", undefined);
    mocked.getInsecureStorage.mockReturnValue(null);
    mocked.storageSettings.useInsecureForRefreshToken = false;
    mocked.getUserProfile.mockResolvedValue(mockUser);
    mocked.promptAsync.mockResolvedValue(authSuccessResult());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const createStepUpPopup = () => ({
    closed: false,
    document: {
      title: "",
      head: { append: vi.fn() },
      body: { style: {}, textContent: "" },
      createElement: (tagName: string) => ({ tagName }),
    },
    close() {
      this.closed = true;
    },
  });

  it.each(["complete", "logout", "discovery error"] as const)(
    "reserves one named window during slow web step-up: %s",
    async (outcome) => {
      const { auth } = await createProvider();
      const popup = createStepUpPopup();
      const open = vi.fn(() => popup);
      vi.stubGlobal("window", { open });
      let finish!: (value: { url: URL }) => void;
      let fail!: (error: Error) => void;
      mocked.stepUp.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          // The step-up builder only needs the URL in this scenario.
          finish = resolve as unknown as typeof finish;
          fail = reject;
        }),
      );
      const pending = auth.stepUp({ acr: "mfa" });
      // No await: the reservation must still be in the original click handler.
      expect(open).toHaveBeenCalledExactlyOnceWith(
        "about:blank",
        expect.stringMatching(/^kinde-step-up-/),
        expect.any(String),
      );
      expect(popup.document.body.textContent).toContain(
        "Preparing verification",
      );
      await vi.waitFor(() => expect(mocked.stepUp).toHaveBeenCalledOnce());
      expect(mocked.promptAsync).not.toHaveBeenCalled();
      if (outcome === "logout") {
        await auth.logout();
        expect(popup.closed).toBe(true);
      }
      if (outcome === "discovery error") {
        fail(new Error("Discovery unavailable"));
        await expect(pending).rejects.toThrow("Discovery unavailable");
      } else {
        if (outcome === "complete") {
          await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
            success: false,
          });
          expect(open).toHaveBeenCalledOnce();
        }
        finish({ url: new URL("https://example.kinde.com/oauth2/auth") });
        await expect(pending).resolves.toMatchObject({
          success: outcome === "complete",
        });
      }
      if (outcome === "complete") {
        expect(popup.document.head.append).toHaveBeenCalledWith({
          tagName: "meta",
          name: "viewport",
          content: "width=device-width, initial-scale=1",
        });
        expect(mocked.promptAsync).toHaveBeenCalledExactlyOnceWith(
          expect.anything(),
          expect.objectContaining({
            windowName: vi.mocked(window.open).mock.calls[0][1],
          }),
        );
      } else {
        expect(mocked.promptAsync).not.toHaveBeenCalled();
      }
      expect(popup.closed).toBe(true);
    },
  );

  it("allows web step-up retry after closing the loading window", async () => {
    const { auth } = await createProvider();
    const firstPopup = createStepUpPopup();
    const open = vi.fn(createStepUpPopup).mockReturnValueOnce(firstPopup);
    vi.stubGlobal("window", { open });

    let finishPreparation!: () => void;
    const preparation = new Promise<void>((resolve) => {
      finishPreparation = resolve;
    });
    const buildStepUpUrl = mocked.stepUp.getMockImplementation()!;
    mocked.stepUp.mockImplementationOnce(async (...args) => {
      await preparation;
      return buildStepUpUrl(...args);
    });

    let finishPrompt!: (result: AuthSessionResult) => void;
    mocked.promptAsync.mockReturnValue(
      new Promise((resolve) => {
        finishPrompt = resolve;
      }),
    );
    const options = { acr: "mfa" } as const;
    const first = auth.stepUp(options);
    await vi.waitFor(() => expect(mocked.stepUp).toHaveBeenCalledOnce());
    firstPopup.close();

    const retry = auth.stepUp(options);
    finishPreparation();
    try {
      expect(open).toHaveBeenCalledTimes(2);
      await expect(first).resolves.toEqual({
        success: false,
        errorMessage: "Verification window was closed.",
      });
      // The first attempt's cleanup must not release the retry's reservation.
      await expect(auth.stepUp(options)).resolves.toEqual({
        success: false,
        errorMessage: "Verification is already in progress.",
      });
    } finally {
      finishPrompt(authSuccessResult());
    }

    await expect(retry).resolves.toMatchObject({ success: true });
    expect(mocked.promptAsync).toHaveBeenCalledOnce();
  });

  it("blocks web step-up retry until the closed Expo prompt settles", async () => {
    const { auth } = await createProvider();
    const popup = createStepUpPopup();
    const open = vi.fn(createStepUpPopup).mockReturnValueOnce(popup);
    vi.stubGlobal("window", { open });

    let finishPrompt!: (result: AuthSessionResult) => void;
    mocked.promptAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        finishPrompt = resolve;
      }),
    );
    const options = { acr: "mfa" } as const;
    const pending = auth.stepUp(options);
    await vi.waitFor(() => expect(mocked.promptAsync).toHaveBeenCalledOnce());
    popup.close();

    const retry = auth.stepUp(options);
    try {
      expect(open).toHaveBeenCalledOnce();
      await expect(retry).resolves.toEqual({
        success: false,
        errorMessage: "Verification is already in progress.",
      });
    } finally {
      finishPrompt(userCancelledAuthResult());
    }
    await expect(pending).resolves.toMatchObject({ success: false });
  });

  it.each(["ios", "android"] as const)(
    "leaves %s step-up presentation to Expo",
    async (os) => {
      const { Platform } = await import("react-native");
      const originalOS = Platform.OS;
      Object.assign(Platform, { OS: os });
      try {
        const { auth } = await createProvider();
        const open = vi.fn();
        vi.stubGlobal("window", { open });
        await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
          success: true,
        });
        expect(open).not.toHaveBeenCalled();
        expect(mocked.promptAsync.mock.calls[0][1]).not.toHaveProperty(
          "windowName",
        );
      } finally {
        Object.assign(Platform, { OS: originalOS });
      }
    },
  );

  it("reports a blocked web popup without starting discovery or the auth prompt", async () => {
    const { auth } = await createProvider();
    vi.stubGlobal("window", { open: () => null });
    await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
      success: false,
    });
    expect(mocked.stepUp).not.toHaveBeenCalled();
    expect(mocked.promptAsync).not.toHaveBeenCalled();
  });

  it("waits for the browser before locking and holds the lock through the refresh token write", async () => {
    const { withTokenSessionLock } = await import("@kinde/js-utils");
    const { auth, storage } = await createProvider();
    let completePrompt!: (result: AuthSessionResult) => void;
    mocked.promptAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        completePrompt = resolve;
      }),
    );
    const tokens = {
      accessToken: "stepped-up-access-token",
      idToken: "stepped-up-id-token",
      refreshToken: "stepped-up-refresh-token",
    };
    mocked.exchangeCodeAsync.mockResolvedValueOnce(tokens);
    let finishWrite!: () => void;
    const pendingWrite = new Promise<undefined>((resolve) => {
      finishWrite = () => resolve(undefined);
    });
    storage.setSessionItem
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(pendingWrite);

    const stepUp = auth.stepUp({ acr: "mfa" });
    try {
      await vi.waitFor(() => expect(mocked.promptAsync).toHaveBeenCalled());
      expect(withTokenSessionLock).not.toHaveBeenCalled();
      expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();

      completePrompt(authSuccessResult());
      await vi.waitFor(() =>
        expect(storage.setSessionItem).toHaveBeenCalledWith(
          StorageKeys.refreshToken,
          tokens.refreshToken,
        ),
      );
      const refresh = vi.fn(async () => undefined);
      const queuedRefresh = withTokenSessionLock(refresh);
      await Promise.resolve();
      expect(refresh).not.toHaveBeenCalled();

      finishWrite();
      await expect(stepUp).resolves.toMatchObject({ success: true });
      await queuedRefresh;
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      completePrompt(authSuccessResult());
      finishWrite();
    }
  });

  it.each(["login", "stepUp"] as const)(
    "clears and revokes the committed tokens when logout overlaps the %s code exchange",
    async (method) => {
      vi.useFakeTimers();
      const { auth, storage } = await createProvider(undefined, undefined, {
        isAuthenticated: true,
      });
      const storedTokens = new Map<StorageKeys, unknown>([
        [StorageKeys.idToken, "old-id-token"],
        [StorageKeys.accessToken, "old-access-token"],
        [StorageKeys.refreshToken, "old-refresh-token"],
      ]);
      storage.getSessionItem.mockImplementation(async (key) => {
        const value = storedTokens.get(key);
        return typeof value === "string" ? value : null;
      });
      storage.setSessionItem.mockImplementation(async (key, value) => {
        storedTokens.set(key, value);
      });
      storage.removeItems.mockImplementation(async (...keys) => {
        for (const key of keys) storedTokens.delete(key);
      });
      storage.removeSessionItem.mockImplementation(async (key) => {
        storedTokens.delete(key);
      });

      const tokens = {
        idToken: "new-id-token",
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
      };
      let completeExchange!: (result: typeof tokens) => void;
      mocked.exchangeCodeAsync.mockReturnValueOnce(
        new Promise((resolve) => {
          completeExchange = resolve;
        }),
      );

      const authentication =
        method === "login" ? auth.login() : auth.stepUp({ acr: "mfa" });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocked.exchangeCodeAsync).toHaveBeenCalledOnce();

      const logout = auth.logout({ revokeToken: true });
      await vi.advanceTimersByTimeAsync(0);
      completeExchange(tokens);

      const result = await authentication;
      if (method === "login") expect(result.success).toBe(true);
      await expect(logout).resolves.toEqual({ success: true });
      expect([...storedTokens]).toEqual([]);
      expect(mocked.setIsAuthenticated.mock.calls).toEqual([[true], [false]]);
      expect(mocked.revokeAsync).toHaveBeenCalledTimes(2);
      expect(mocked.revokeAsync).toHaveBeenCalledWith(
        expect.objectContaining({ token: tokens.accessToken }),
        expect.any(Object),
      );
      expect(mocked.revokeAsync).toHaveBeenCalledWith(
        expect.objectContaining({ token: tokens.refreshToken }),
        expect.any(Object),
      );
    },
  );

  it("revokes the captured refresh token when the access read and cleanup fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { auth, storage } = await createProvider();
    storage.getSessionItem.mockImplementation(async (key) => {
      if (key === StorageKeys.accessToken) {
        throw new Error("Access token is unreadable.");
      }
      return key === StorageKeys.refreshToken ? "refresh-token" : null;
    });
    storage.removeItems.mockRejectedValueOnce(
      new Error("Could not remove the local tokens."),
    );

    await expect(auth.logout({ revokeToken: true })).resolves.toEqual({
      success: false,
    });
    expect(mocked.revokeAsync).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        token: "refresh-token",
        tokenTypeHint: "refresh_token",
      }),
      expect.any(Object),
    );
  });

  it.each([1, 2])(
    "does not report step-up success after logout during profile read %i",
    async (readNumber) => {
      const onEvent = vi.fn();
      const onSuccess = vi.fn();
      const { auth } = await createProvider({ onEvent, onSuccess });
      let completeProfileRead!: (user: UserProfile) => void;
      const pendingProfile = new Promise<UserProfile>((resolve) => {
        completeProfileRead = resolve;
      });
      if (readNumber === 2)
        mocked.getUserProfile.mockResolvedValueOnce(mockUser);
      mocked.getUserProfile.mockReturnValueOnce(pendingProfile);

      const stepUp = auth.stepUp({ acr: "mfa" });
      try {
        await vi.waitFor(() =>
          expect(mocked.getUserProfile).toHaveBeenCalledTimes(readNumber),
        );
        await expect(auth.logout()).resolves.toEqual({ success: true });
      } finally {
        completeProfileRead(mockUser);
      }

      await expect(stepUp).resolves.toEqual({
        success: false,
        errorMessage: "The session ended before step-up completed.",
      });
      expect(onEvent.mock.calls.map(([event]) => event)).toEqual(["logout"]);
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it("waits for the web step-up prompt before hosted logout", async () => {
    vi.useFakeTimers();
    const { withTokenSessionLock } = await import("@kinde/js-utils");
    const { auth, storage } = await createProvider();
    const popup = createStepUpPopup();
    vi.stubGlobal("window", {
      open: vi.fn(createStepUpPopup).mockReturnValueOnce(popup),
    });
    let completePrompt!: (result: AuthSessionResult) => void;
    mocked.promptAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        completePrompt = resolve;
      }),
    );

    const stepUp = auth.stepUp({ acr: "mfa" });
    let logout: ReturnType<typeof auth.logout>;
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(mocked.promptAsync).toHaveBeenCalledOnce();
      logout = auth.logout();
      const enterSessionLock = vi.fn(async () => undefined);
      void withTokenSessionLock(enterSessionLock);
      await vi.advanceTimersByTimeAsync(0);

      expect(popup.closed).toBe(true);
      expect(storage.removeItems).toHaveBeenCalledWith(
        StorageKeys.accessToken,
        StorageKeys.idToken,
      );
      expect(mocked.setIsAuthenticated).toHaveBeenCalledWith(false);
      expect(enterSessionLock).toHaveBeenCalledOnce();
      expect(mocked.openAuthSessionAsync).not.toHaveBeenCalled();
    } finally {
      completePrompt(authSuccessResult());
    }

    await expect(logout).resolves.toEqual({ success: true });
    expect(mocked.openAuthSessionAsync).toHaveBeenCalledOnce();
    await expect(stepUp).resolves.toEqual({
      success: false,
      errorMessage: "The session ended before step-up completed.",
    });
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
    expect(storage.setSessionItem).not.toHaveBeenCalled();

    await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
      success: true,
    });
  });

  it.each([StorageKeys.accessToken, StorageKeys.refreshToken])(
    "clears the session when the step-up %s write fails",
    async (failedKey) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onError = vi.fn();
      const { auth, storage } = await createProvider({ onError }, undefined, {
        isAuthenticated: true,
      });
      const storedTokens = new Map<StorageKeys, unknown>([
        [StorageKeys.idToken, "old-id-token"],
        [StorageKeys.accessToken, "old-access-token"],
        [StorageKeys.refreshToken, "old-refresh-token"],
      ]);
      const writeError = new Error("Could not persist the replacement token.");
      storage.setSessionItem.mockImplementation(async (key, value) => {
        if (key === failedKey) throw writeError;
        storedTokens.set(key, value);
      });
      storage.removeSessionItem.mockImplementation(async (key) => {
        storedTokens.delete(key);
      });
      mocked.exchangeCodeAsync.mockResolvedValueOnce({
        idToken: "new-id-token",
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
      });

      expect(auth.isAuthenticated).toBe(true);
      await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
        success: false,
        errorMessage: writeError.message,
      });
      expect([...storedTokens]).toEqual([]);
      expect(mocked.setIsAuthenticated).toHaveBeenCalledExactlyOnceWith(false);
      expect(mocked.clearRefreshTimer).toHaveBeenCalledOnce();
      expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        { error: "ERR_LOGIN", errorDescription: writeError.message },
        {},
        auth,
      );
    },
  );

  it("clears the session when the login refresh token write fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { auth, storage } = await createProvider();
    const storedTokens = new Map<StorageKeys, string>();
    const writeError = new Error("Could not persist the refresh token.");
    storage.setSessionItem.mockImplementation(async (key, value) => {
      if (key === StorageKeys.refreshToken) throw writeError;
      storedTokens.set(key, value as string);
    });
    storage.getSessionItem.mockImplementation(
      async (key) => storedTokens.get(key) ?? null,
    );
    storage.removeSessionItem.mockImplementation(async (key) => {
      storedTokens.delete(key);
    });
    mocked.exchangeCodeAsync.mockResolvedValueOnce({
      idToken: "new-id-token",
      accessToken: "new-access-token",
      refreshToken: "new-refresh-token",
    });

    await expect(auth.login()).resolves.toEqual({
      success: false,
      errorMessage: writeError.message,
    });
    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(storedTokens.size).toBe(0);
  });

  it("releases the lock when exchange times out and ignores a late token response", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { withTokenSessionLock } = await import("@kinde/js-utils");
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const { auth, storage } = await createProvider({ onSuccess, onError });
    const tokens = {
      accessToken: "late-access-token",
      idToken: "late-id-token",
      refreshToken: "late-refresh-token",
    };
    let completeExchange!: (result: typeof tokens) => void;
    mocked.exchangeCodeAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        completeExchange = resolve;
      }),
    );

    const stepUp = auth.stepUp({ acr: "mfa" });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocked.exchangeCodeAsync).toHaveBeenCalledTimes(1);
    const refresh = vi.fn(async () => undefined);
    const queuedRefresh = withTokenSessionLock(refresh);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await expect(stepUp).resolves.toEqual({
      success: false,
      errorMessage: "Authorization code exchange timed out.",
    });
    await queuedRefresh;
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);

    completeExchange(tokens);
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.setSessionItem).not.toHaveBeenCalled();
    expect(storage.removeSessionItem).not.toHaveBeenCalled();
    expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each(["login", "stepUp"] as const)(
    "releases logout after the shared validation deadline for %s and ignores a late result",
    async (method) => {
      vi.useFakeTimers();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });
      let finishAccessCheck!: (result: { valid: boolean }) => void;
      const accessCheck = new Promise<{ valid: boolean }>((resolve) => {
        finishAccessCheck = resolve;
      });
      mocked.validateToken
        .mockImplementationOnce(
          () =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ valid: true }), 20_000),
            ),
        )
        .mockReturnValueOnce(accessCheck);

      const authentication =
        method === "login" ? auth.login() : auth.stepUp({ acr: "mfa" });
      let logout: ReturnType<typeof auth.logout> | undefined;
      try {
        await vi.advanceTimersByTimeAsync(20_000);
        expect(mocked.validateToken).toHaveBeenCalledTimes(2);
        logout = auth.logout();

        await vi.advanceTimersByTimeAsync(9_999);
        expect(storage.removeItems).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(storage.removeItems).toHaveBeenCalledOnce();
        await expect(authentication).resolves.toEqual({
          success: false,
          errorMessage: "Token validation timed out.",
        });
        await expect(logout).resolves.toEqual({ success: true });
        expect(storage.setSessionItem).not.toHaveBeenCalled();
      } finally {
        finishAccessCheck({ valid: true });
        await vi.advanceTimersByTimeAsync(0);
        await Promise.all([authentication, logout]);
      }

      expect(storage.setSessionItem).not.toHaveBeenCalled();
      expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
      expect(mocked.setIsAuthenticated).toHaveBeenCalledExactlyOnceWith(false);
    },
  );

  it.each([
    ["access token", { idToken: "stepped-up-id-token", refreshToken: "RT2" }],
    [
      "ID token",
      { accessToken: "stepped-up-access-token", refreshToken: "RT2" },
    ],
  ] as const)(
    "leaves the existing session untouched when step-up omits the %s",
    async (_missingToken, exchangeCodeResponse) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onSuccess = vi.fn();
      const { auth, storage } = await createProvider({ onSuccess });
      mocked.exchangeCodeAsync.mockResolvedValueOnce(exchangeCodeResponse);

      await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
        success: false,
        errorMessage:
          "Step-up did not return both an access token and an ID token.",
      });
      expect(storage.setSessionItem).not.toHaveBeenCalled();
      expect(storage.removeSessionItem).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["ID", [false]],
    ["access", [true, false]],
  ] as const)(
    "leaves the existing session untouched when enhanced security rejects the %s token",
    async (tokenName, validationResults) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onSuccess = vi.fn();
      const { auth, storage } = await createProvider(
        { onSuccess },
        { enhancedSecurity: true },
      );
      mocked.exchangeCodeAsync.mockResolvedValueOnce({
        accessToken: "stepped-up-access-token",
        idToken: "stepped-up-id-token",
        refreshToken: "RT2",
      });
      for (const valid of validationResults) {
        mocked.validateToken.mockResolvedValueOnce({ valid });
      }

      await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
        success: false,
        errorMessage: `Step-up returned an invalid ${tokenName} token.`,
      });
      expect(mocked.validateToken).toHaveBeenCalledTimes(
        validationResults.length,
      );
      expect(storage.setSessionItem).not.toHaveBeenCalled();
      expect(storage.removeSessionItem).not.toHaveBeenCalled();
      expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      name: "accepts the generated nonce on a plain step-up request",
      claims: { nonce: GENERATED_STEP_UP_NONCE },
      success: true,
    },
    {
      name: "accepts the generated nonce even if reauth state replaces it in the built URL",
      restoredNonce: "old-nonce",
      claims: { nonce: GENERATED_STEP_UP_NONCE },
      success: true,
    },
    {
      name: "rejects the nonce from reauth state in the ID token",
      restoredNonce: "old-nonce",
      claims: { nonce: "old-nonce" },
      success: false,
    },
    { name: "rejects a missing ID-token nonce", claims: {}, success: false },
  ])("$name", async ({ restoredNonce, claims, success }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { auth, storage } = await createProvider();
    const builderNonce = restoredNonce ?? GENERATED_STEP_UP_NONCE;
    const url = new URL("https://example.kinde.com/oauth2/auth");
    url.searchParams.set("nonce", builderNonce);
    mocked.stepUp.mockResolvedValueOnce({
      url,
      state: "expo-state",
      nonce: builderNonce,
      codeChallenge: "expo-challenge",
      codeVerifier: "shared-verifier",
    });
    vi.mocked(jwtDecoder).mockReturnValueOnce(claims);

    const result = await auth.stepUp({
      acr: "mfa",
      ...(restoredNonce && {
        reauthState: btoa(JSON.stringify({ nonce: restoredNonce })),
      }),
    });

    expect(jwtDecoder).toHaveBeenCalledWith("id-token");
    if (success) {
      expect(result.success).toBe(true);
      expect(storage.setSessionItem).toHaveBeenCalledWith(
        StorageKeys.idToken,
        "id-token",
      );
    } else {
      expect(result).toEqual({
        success: false,
        errorMessage: "Step-up ID token nonce does not match the request.",
      });
      expect(storage.setSessionItem).not.toHaveBeenCalled();
      expect(storage.removeSessionItem).not.toHaveBeenCalled();
    }
    const promptedUrl = mocked.promptAsync.mock.calls[0][1].url;
    expect(new URL(promptedUrl!).searchParams.getAll("nonce")).toEqual([
      GENERATED_STEP_UP_NONCE,
    ]);
  });

  it.each([
    ["phr", 0, "mfa", 1005, false, 0],
    ["phr", 0, "phr", 969, false, 0],
    ["phr", 0, "phr", undefined, false, 0],
    ["phr", 0, "phr", 1005, true, 0],
    ["mfa", 0, "phr", 1005, true, 0],
    ["phr", 0, "phr", 1000, true, 30],
    ["phr", 0, "phr", 1010, true, -30],
    ["phr", 0, "phr", 1041, false, 0],
    [undefined, 300, undefined, 679, false, 0],
    [undefined, 300, undefined, 680, true, 0],
    [undefined, undefined, undefined, undefined, true, 0],
  ] as const)(
    "validates step-up context before writing: %j %j %j %j → %j (device offset: %is)",
    async (requiredAcr, sentMaxAge, acr, authTime, success, deviceOffset) => {
      vi.useFakeTimers();
      vi.setSystemTime((1000 + deviceOffset) * 1000);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { auth, storage } = await createProvider();
      const url = new URL("https://example.kinde.com/oauth2/auth");
      if (requiredAcr) url.searchParams.set("acr_values", requiredAcr);
      if (sentMaxAge === undefined) {
        url.searchParams.set("prompt", "login");
      } else {
        url.searchParams.set("max_age", String(sentMaxAge));
      }
      mocked.stepUp.mockResolvedValueOnce({
        url,
        state: "expo-state",
        nonce: "shared-nonce",
        codeChallenge: "expo-challenge",
        codeVerifier: "shared-verifier",
      });
      mocked.promptAsync.mockImplementationOnce(async () => {
        vi.setSystemTime((1010 + deviceOffset) * 1000);
        return authSuccessResult();
      });
      vi.mocked(jwtDecoder).mockReturnValueOnce({
        nonce: GENERATED_STEP_UP_NONCE,
        acr,
        auth_time: authTime,
      });
      const result = await auth.stepUp({
        acr: requiredAcr,
        maxAge: sentMaxAge ?? 0,
      });
      expect(result.success).toBe(success);
      if (!success) {
        expect(result).toMatchObject({
          errorMessage:
            "Step-up did not meet the requested authentication context.",
        });
        expect(storage.setSessionItem).not.toHaveBeenCalled();
        expect(storage.removeSessionItem).not.toHaveBeenCalled();
        expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
      }
    },
  );

  it("leaves the existing session untouched when step-up omits a replacement refresh token", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onSuccess = vi.fn();
    const { auth, storage } = await createProvider({ onSuccess });
    storage.getSessionItem.mockResolvedValueOnce("RT1");
    mocked.exchangeCodeAsync.mockResolvedValueOnce({
      accessToken: "stepped-up-access-token",
      idToken: "stepped-up-id-token",
    });

    await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
      success: false,
      errorMessage: "Step-up did not return a replacement refresh token.",
    });
    expect(storage.getSessionItem).toHaveBeenCalledWith(
      StorageKeys.refreshToken,
    );
    expect(storage.setSessionItem).not.toHaveBeenCalled();
    expect(storage.removeSessionItem).not.toHaveBeenCalled();
    expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each(["split web", "native"] as const)(
    "sends the replacement refresh token after step-up (%s)",
    async (mode) => {
      const splitWeb = mode === "split web";
      const {
        clearActiveStorage,
        clearInsecureStorage,
        LocalStorage,
        MemoryStorage,
        refreshToken,
        setActiveStorage,
        setInsecureStorage,
        storageSettings,
      } =
        await vi.importActual<typeof import("@kinde/js-utils")>(
          "@kinde/js-utils",
        );
      const domain = splitWeb
        ? "https://auth.example.test"
        : "https://example.kinde.com";
      const clientId = "client-id";
      let storage: SessionManager;
      if (mode === "native") {
        const { ExpoSecureStore } = await vi.importActual<
          typeof import("./storage/ExpoSecureStore")
        >("./storage/ExpoSecureStore");
        storage = new ExpoSecureStore();
      } else {
        storage = new MemoryStorage();
      }
      if (splitWeb) {
        const values = new Map<string, string>();
        vi.stubGlobal("localStorage", {
          getItem: (key: string) => values.get(key) ?? null,
          setItem: (key: string, value: string) => {
            values.set(key, value);
          },
          removeItem: (key: string) => {
            values.delete(key);
          },
        });
      }
      const refreshStorage = splitWeb ? new LocalStorage() : storage;
      await refreshStorage.setSessionItem(StorageKeys.refreshToken, "RT1");
      configureProviderState(storage);

      const { KindeAuthProvider } = await import("./KindeAuthProvider");
      const providerElement = KindeAuthProvider({
        children: null,
        config: { domain, clientId },
      });
      const auth = (providerElement as { props: { value: KindeAuthHook } })
        .props.value;
      const exchangeCodeResponse = {
        accessToken: "stepped-up-access-token",
        idToken: "stepped-up-id-token",
        refreshToken: "RT2",
      };
      mocked.exchangeCodeAsync.mockResolvedValueOnce(exchangeCodeResponse);
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({ access_token: "refreshed-access-token" }),
        );
      vi.stubGlobal("fetch", fetchMock);

      setActiveStorage(storage);
      const previousSetting = storageSettings.useInsecureForRefreshToken;
      try {
        if (splitWeb) {
          setInsecureStorage(refreshStorage);
          mocked.getInsecureStorage.mockReturnValue(refreshStorage);
          storageSettings.useInsecureForRefreshToken = true;
          mocked.storageSettings.useInsecureForRefreshToken = true;
        }

        await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
          success: true,
        });
        expect(
          await refreshStorage.getSessionItem(StorageKeys.refreshToken),
        ).toBe("RT2");
        if (splitWeb) {
          expect(
            await storage.getSessionItem(StorageKeys.refreshToken),
          ).toBeNull();
        }
        expect(mocked.refreshToken).not.toHaveBeenCalled();

        await expect(refreshToken({ domain, clientId })).resolves.toMatchObject(
          {
            success: true,
          },
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, request] = fetchMock.mock.calls[0];
        expect(url).toBe(`${domain}/oauth2/token`);
        expect(request?.method).toBe("POST");
        const body = new URLSearchParams(String(request?.body));
        expect(body.get("grant_type")).toBe("refresh_token");
        expect(body.get("refresh_token")).toBe("RT2");
      } finally {
        if (splitWeb) {
          clearInsecureStorage();
          mocked.getInsecureStorage.mockReturnValue(null);
          storageSettings.useInsecureForRefreshToken = previousSetting;
          mocked.storageSettings.useInsecureForRefreshToken = false;
        }
        clearActiveStorage();
      }
    },
  );
});

describe("KindeAuthProvider callback errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mocked.getUserProfile.mockResolvedValue(mockUser);
    mocked.promptAsync.mockResolvedValue(authSuccessResult());
  });

  it.each([
    {
      code: "unmet_authentication_requirements",
      className: "UnmetAuthenticationRequirementsError",
      options: { acr: "mfa", maxAge: 0 },
    },
    {
      code: "login_required",
      className: "LoginRequiredError",
      options: { acrValues: "mfa", maxAge: 0 },
    },
  ] as const)(
    "should reject $code with the shared error class and preserve the session without retrying",
    async ({ code, className, options }) => {
      const errors = await import("./index");
      const onError = vi.fn();
      const onSuccess = vi.fn();
      const onEvent = vi.fn();
      const { auth, storage } = await createProvider({
        onError,
        onSuccess,
        onEvent,
      });
      mocked.promptAsync.mockResolvedValueOnce(authOAuthErrorResult(code));

      const result = auth.stepUp(options);

      await expect(result).rejects.toBeInstanceOf(errors[className]);
      await expect(result).rejects.toMatchObject({
        error: code,
        errorDescription: "Extra verification could not be completed",
        state: "expo-state",
        acr: "mfa",
        maxAge: 0,
      });
      expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
      expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
      expect(storage.setSessionItem).not.toHaveBeenCalled();
      expect(storage.removeSessionItem).not.toHaveBeenCalled();
      expect(storage.removeItems).not.toHaveBeenCalled();
      expect(mocked.clearInsecureStorage).not.toHaveBeenCalled();
      expect(mocked.setRefreshTimer).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onEvent).not.toHaveBeenCalled();
    },
  );

  it.each(["login", "register"] as const)(
    "returns the existing failure result when %s cannot meet a requested context",
    async (method) => {
      const { mapLoginMethodParamsForUrl } =
        await vi.importActual<typeof import("@kinde/js-utils")>(
          "@kinde/js-utils",
        );
      mocked.mapLoginMethodParamsForUrl.mockImplementationOnce(
        mapLoginMethodParamsForUrl,
      );
      const onError = vi.fn();
      const { auth } = await createProvider({ onError });
      mocked.promptAsync.mockResolvedValueOnce(
        authOAuthErrorResult("unmet_authentication_requirements"),
      );

      await expect(
        auth[method]({ acrValues: "phr", maxAge: 0 }),
      ).resolves.toEqual({
        success: false,
        errorMessage: "Unknown error",
      });
      expect(mocked.authRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({
            acr_values: "phr",
            max_age: "0",
          }),
        }),
      );
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        { error: "ERR_LOGIN", errorDescription: "Unknown error" },
        {},
        auth,
      );
      expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
      expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
    },
  );

  it("uses Expo's state_mismatch instead of the raw callback error", async () => {
    const { auth, storage } = await createProvider();
    mocked.promptAsync.mockResolvedValueOnce(
      authOAuthErrorResult("state_mismatch", {
        error: "unmet_authentication_requirements",
      }),
    );

    await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
      success: false,
      errorMessage: "Unknown error",
    });
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
    expect(storage.setSessionItem).not.toHaveBeenCalled();
  });

  it.each(["wrong-state", ""])(
    "should not report a typed callback error for invalid state: %j",
    async (state) => {
      const { auth, storage } = await createProvider();
      mocked.promptAsync.mockResolvedValueOnce(
        authOAuthErrorResult("unmet_authentication_requirements", { state }),
      );

      await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
        success: false,
        errorMessage: "Unknown error",
      });
      expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
      expect(storage.setSessionItem).not.toHaveBeenCalled();
    },
  );

  it("should retain generic failure handling for unrelated OAuth errors", async () => {
    const onError = vi.fn();
    const { auth } = await createProvider({ onError });
    mocked.promptAsync.mockResolvedValueOnce(
      authOAuthErrorResult("access_denied"),
    );

    await expect(auth.stepUp({ acr: "mfa" })).resolves.toEqual({
      success: false,
      errorMessage: "Unknown error",
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
  });
});

describe("KindeAuthProvider switchOrg", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mocked.getUserProfile.mockResolvedValue(mockUser);
    mocked.promptAsync.mockResolvedValue(authSuccessResult());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("completes silently when prompt none succeeds", async () => {
    const onSuccess = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();
    const { switchOrg } = await createProvider({
      onError,
      onEvent,
      onSuccess,
    });

    const result = await switchOrg("org_abc");

    expect(result).toEqual({
      success: true,
      accessToken: "access-token",
      idToken: "id-token",
    });
    expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        orgCode: "org_abc",
        prompt: "none",
      }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(
      mockUser,
      {},
      expect.objectContaining({ switchOrg: expect.any(Function) }),
    );
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(
      "switchOrg",
      expect.objectContaining({ success: true }),
      expect.objectContaining({ switchOrg: expect.any(Function) }),
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("returns the existing failure without interactive retry when silent auth requires login", async () => {
    const onSuccess = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();

    mocked.promptAsync.mockResolvedValueOnce(
      authOAuthErrorResult("login_required"),
    );

    const { auth, switchOrg } = await createProvider({
      onError,
      onEvent,
      onSuccess,
    });

    await expect(switchOrg("org_abc")).resolves.toEqual({
      success: false,
      errorMessage: "Unknown error",
    });
    expect(mocked.promptAsync).toHaveBeenCalledTimes(1);
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenCalledTimes(1);
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        orgCode: "org_abc",
        prompt: "none",
      }),
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      { error: "ERR_LOGIN", errorDescription: "Unknown error" },
      {},
      auth,
    );
    expect(mocked.exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it("falls back to interactive login after silent timeout and fires callbacks once", async () => {
    vi.useFakeTimers();
    const onSuccess = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();

    mocked.promptAsync.mockImplementationOnce(() => new Promise(() => {}));
    mocked.promptAsync.mockResolvedValueOnce(authSuccessResult());

    const { switchOrg } = await createProvider({
      onError,
      onEvent,
      onSuccess,
    });
    const switchOrgPromise = switchOrg("org_abc");

    await vi.advanceTimersByTimeAsync(SWITCH_ORG_SILENT_AUTH_TIMEOUT_MS);
    const result = await switchOrgPromise;

    expect(result).toEqual({
      success: true,
      accessToken: "access-token",
      idToken: "id-token",
    });
    expect(mocked.promptAsync).toHaveBeenCalledTimes(2);
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        orgCode: "org_abc",
        prompt: "none",
      }),
    );
    expect(mocked.mapLoginMethodParamsForUrl).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        orgCode: "org_abc",
        prompt: "login",
      }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(
      "switchOrg",
      expect.objectContaining({ success: true }),
      expect.anything(),
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports error when interactive fallback is cancelled after silent timeout", async () => {
    vi.useFakeTimers();
    const onSuccess = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();

    mocked.promptAsync.mockImplementationOnce(() => new Promise(() => {}));
    mocked.promptAsync.mockResolvedValueOnce(userCancelledAuthResult());

    const { switchOrg } = await createProvider({
      onError,
      onEvent,
      onSuccess,
    });
    const switchOrgPromise = switchOrg("org_abc");

    await vi.advanceTimersByTimeAsync(SWITCH_ORG_SILENT_AUTH_TIMEOUT_MS);
    const result = await switchOrgPromise;

    expect(result).toEqual({
      success: false,
      errorMessage: "Unknown error",
    });
    expect(mocked.promptAsync).toHaveBeenCalledTimes(2);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      {
        error: "ERR_LOGIN",
        errorDescription: "Unknown error",
      },
      {},
      expect.objectContaining({ switchOrg: expect.any(Function) }),
    );
    expect(onError).not.toHaveBeenCalledWith(
      expect.objectContaining({
        errorDescription: SWITCH_ORG_SILENT_AUTH_TIMEOUT_MESSAGE,
      }),
      expect.anything(),
      expect.anything(),
    );
  });
});

describe("KindeAuthProvider edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mocked.getInsecureStorage.mockReturnValue(null);
    mocked.storageSettings.useInsecureForRefreshToken = false;
    mocked.getUserProfile.mockResolvedValue(mockUser);
    mocked.promptAsync.mockResolvedValue(authSuccessResult());
    mocked.exchangeCodeAsync.mockResolvedValue({
      accessToken: "access-token",
      idToken: "id-token",
    });
    mocked.validateToken.mockResolvedValue({ valid: true });
    mocked.refreshToken.mockResolvedValue({ success: false });
    mocked.makeRedirectUri.mockReturnValue("kinde://redirect");
    mocked.isStepUpSupported.mockResolvedValue(true);
    mocked.revokeAsync.mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const effectCallbacks = () =>
    vi.mocked(React.useEffect).mock.calls.map(([effect]) => effect);

  const createStepUpPopup = () => ({
    closed: false,
    document: {
      title: "",
      head: { append: vi.fn() },
      body: { style: {}, textContent: "" },
      createElement: (tagName: string) => ({ tagName }),
    },
    close() {
      this.closed = true;
    },
  });

  describe("configuration", () => {
    it("throws when config.domain is missing", async () => {
      const { KindeAuthProvider } = await import("./KindeAuthProvider");

      expect(() =>
        KindeAuthProvider({
          children: null,
          config: { domain: undefined, clientId: "client-id" },
        }),
      ).toThrow("KindeAuthProvider config.domain prop is undefined");
    });

    it("throws when config.clientId is missing", async () => {
      const { KindeAuthProvider } = await import("./KindeAuthProvider");

      expect(() =>
        KindeAuthProvider({
          children: null,
          config: {
            domain: "https://example.kinde.com",
            clientId: undefined,
          },
        }),
      ).toThrow("KindeAuthProvider config.clientId prop is undefined");
    });

    it("upgrades an http domain to https", async () => {
      const { auth } = await createProvider(undefined, {
        domain: "HTTP://example.kinde.com",
      });

      await auth.login();

      expect(mocked.promptAsync).toHaveBeenCalledWith(
        { authorizationEndpoint: "https://example.kinde.com/oauth2/auth" },
        expect.anything(),
      );
    });

    it("rejects authentication when no redirect URL can be resolved", async () => {
      mocked.makeRedirectUri.mockReturnValue("");
      const onError = vi.fn();
      const { auth } = await createProvider({ onError });

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage:
          "A valid redirect URL is required for the current platform.",
      });
      expect(mocked.promptAsync).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ error: "ERR_LOGIN" }),
        {},
        expect.anything(),
      );
    });
  });

  describe("before storage is ready", () => {
    const renderWithoutStorage = async () => {
      const useStateMock = React.useState as unknown as ReturnType<
        typeof vi.fn
      >;
      useStateMock.mockReset();
      useStateMock
        .mockImplementationOnce(() => [false, mocked.setIsAuthenticated])
        .mockImplementationOnce(() => [true, vi.fn()])
        .mockImplementationOnce(() => [undefined, vi.fn()])
        .mockImplementationOnce(() => [false, vi.fn()]);

      const { KindeAuthProvider } = await import("./KindeAuthProvider");
      const element = KindeAuthProvider({
        children: null,
        config: { clientId: "client-id", domain: "https://example.kinde.com" },
      });
      const auth = vi.mocked(React.useMemo).mock.results.at(-1)!
        .value as KindeAuthHook;
      return { element, auth };
    };

    it("renders nothing until storage is initialised", async () => {
      const { element } = await renderWithoutStorage();

      expect(element).toBeNull();
    });

    it("returns safe defaults from methods that need storage", async () => {
      const { auth } = await renderWithoutStorage();

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage: "Storage is not ready",
      });
      await expect(auth.logout()).resolves.toEqual({ success: false });
      await expect(auth.getAccessToken()).resolves.toBeNull();
      await expect(auth.getIdToken()).resolves.toBeNull();
      await expect(auth.getDecodedToken()).resolves.toBeNull();
      expect(mocked.promptAsync).not.toHaveBeenCalled();
    });
  });

  describe("effects", () => {
    it("prefetches step-up discovery on web and ignores failures", async () => {
      mocked.isStepUpSupported.mockRejectedValueOnce(new Error("offline"));
      await createProvider();

      const [prefetch] = effectCallbacks();
      expect(() => prefetch()).not.toThrow();
      await Promise.resolve();

      expect(mocked.isStepUpSupported).toHaveBeenCalledWith(
        "https://example.kinde.com",
      );
    });

    it("skips the discovery prefetch on native platforms", async () => {
      await createProvider();
      const { Platform } = await import("react-native");
      const originalOS = Platform.OS;
      Platform.OS = "ios";

      try {
        const [prefetch] = effectCallbacks();
        prefetch();

        expect(mocked.isStepUpSupported).not.toHaveBeenCalled();
      } finally {
        Platform.OS = originalOS;
      }
    });

    it("initialises storage, restores the session and reports refreshes", async () => {
      const onEvent = vi.fn();
      mocked.refreshToken.mockImplementationOnce((async (args: {
        onRefresh: (data: unknown) => void;
      }) => {
        args.onRefresh({ success: true, accessToken: "refreshed" });
        return { success: true };
      }) as never);
      await createProvider({ onEvent });

      const [, initialiseStorage] = effectCallbacks();
      initialiseStorage();

      await vi.waitFor(() =>
        expect(mocked.setIsAuthenticated).toHaveBeenCalledWith(true),
      );
      expect(mocked.refreshToken).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: "https://example.kinde.com",
          clientId: "client-id",
        }),
      );
      expect(onEvent).toHaveBeenCalledWith(
        "tokenRefreshed",
        { success: true, accessToken: "refreshed" },
        expect.anything(),
      );
    });

    it("leaves the user signed out when the startup refresh fails", async () => {
      await createProvider();

      const [, initialiseStorage] = effectCallbacks();
      initialiseStorage();

      await vi.waitFor(() => expect(mocked.refreshToken).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocked.setIsAuthenticated).not.toHaveBeenCalled();
    });

    it.each([
      [new Error("disk full"), "disk full"],
      ["not an error", "Unknown error"],
    ])(
      "reports storage initialisation failures (%s)",
      async (thrown, message) => {
        const onError = vi.fn();
        mocked.clearInsecureStorage.mockImplementationOnce(() => {
          throw thrown;
        });
        await createProvider({ onError });

        const [, initialiseStorage] = effectCallbacks();
        initialiseStorage();

        await vi.waitFor(() =>
          expect(onError).toHaveBeenCalledWith(
            {
              error: "ERR_STORAGE",
              errorDescription: `Failed to initialize storage: ${message}`,
            },
            {},
            expect.anything(),
          ),
        );
        expect(mocked.refreshToken).not.toHaveBeenCalled();
      },
    );
  });

  describe("enhanced security claim checks", () => {
    it("expects the https issuer when the domain is configured over http", async () => {
      const { auth } = await createProvider(undefined, {
        domain: "http://auth.example.com/",
        enhancedSecurity: true,
      });

      await expect(auth.login()).resolves.toMatchObject({ success: true });

      expect(mocked.validateToken).toHaveBeenCalledWith(
        expect.objectContaining({
          token: "id-token",
          issuer: "https://auth.example.com",
        }),
      );
      expect(mocked.validateToken).toHaveBeenCalledWith(
        expect.objectContaining({
          token: "access-token",
          issuer: "https://auth.example.com",
        }),
      );
    });

    it("checks issuer, lifetime, algorithm and ID token audience on step-up tokens", async () => {
      const { auth } = await createProvider(undefined, {
        enhancedSecurity: true,
      });
      mocked.exchangeCodeAsync.mockResolvedValueOnce({
        accessToken: "stepped-up-access-token",
        idToken: "stepped-up-id-token",
        refreshToken: "RT2",
      });

      await auth.stepUp({ acr: "mfa" });

      expect(mocked.validateToken).toHaveBeenNthCalledWith(1, {
        token: "stepped-up-id-token",
        domain: "https://example.kinde.com",
        issuer: "https://example.kinde.com",
        audience: "client-id",
        clockTolerance: 30,
        algorithms: ["RS256"],
      });
      expect(mocked.validateToken).toHaveBeenNthCalledWith(2, {
        token: "stepped-up-access-token",
        domain: "https://example.kinde.com",
        issuer: "https://example.kinde.com",
        clockTolerance: 30,
        algorithms: ["RS256"],
      });
    });
  });

  describe("enhanced security login", () => {
    it("stores both tokens when they validate", async () => {
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });

      await expect(auth.login()).resolves.toMatchObject({ success: true });

      expect(mocked.validateToken).toHaveBeenCalledWith({
        token: "id-token",
        domain: "https://example.kinde.com",
        issuer: "https://example.kinde.com",
        audience: "client-id",
        clockTolerance: 30,
        algorithms: ["RS256"],
      });
      expect(mocked.validateToken).toHaveBeenCalledWith({
        token: "access-token",
        domain: "https://example.kinde.com",
        issuer: "https://example.kinde.com",
        clockTolerance: 30,
        algorithms: ["RS256"],
      });
      expect(storage.setSessionItem).toHaveBeenCalledWith(
        StorageKeys.idToken,
        "id-token",
      );
      expect(storage.setSessionItem).toHaveBeenCalledWith(
        StorageKeys.accessToken,
        "access-token",
      );
      expect(mocked.setIsAuthenticated).toHaveBeenCalledWith(true);
    });

    it("does not store tokens that fail validation", async () => {
      mocked.validateToken.mockResolvedValue({
        valid: false,
        message: "bad signature",
      } as never);
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });

      await auth.login();

      expect(storage.setSessionItem).not.toHaveBeenCalledWith(
        StorageKeys.idToken,
        expect.anything(),
      );
      expect(storage.setSessionItem).not.toHaveBeenCalledWith(
        StorageKeys.accessToken,
        expect.anything(),
      );
      expect(console.error).toHaveBeenCalledWith(
        "Invalid id token",
        "bad signature",
      );
      expect(console.error).toHaveBeenCalledWith(
        "Invalid access token",
        "bad signature",
      );
      expect(mocked.setIsAuthenticated).not.toHaveBeenCalledWith(true);
    });

    it("times out when validation finishes after the deadline", async () => {
      let now = 1_000_000;
      vi.spyOn(Date, "now").mockImplementation(() => now);
      mocked.validateToken.mockImplementationOnce(async () => {
        now += 30_000;
        return { valid: true };
      });
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage: "Token validation timed out.",
      });
      expect(storage.setSessionItem).not.toHaveBeenCalled();
    });

    it("times out when no time is left for the access token validation", async () => {
      const now = 1_000_000;
      let calls = 0;
      let expireAfter = Number.POSITIVE_INFINITY;
      vi.spyOn(Date, "now").mockImplementation(() =>
        calls++ >= expireAfter ? now + 30_000 : now,
      );
      mocked.validateToken.mockImplementationOnce(async () => {
        // Allow the post-validation deadline check, then run out of time.
        expireAfter = calls + 1;
        return { valid: true };
      });
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage: "Token validation timed out.",
      });
      expect(mocked.validateToken).toHaveBeenCalledTimes(1);
      expect(storage.setSessionItem).not.toHaveBeenCalled();
    });

    it("validates step-up tokens and completes when both are valid", async () => {
      mocked.exchangeCodeAsync.mockResolvedValueOnce({
        accessToken: "step-up-access",
        idToken: "step-up-id",
        refreshToken: "step-up-refresh",
      });
      const { auth, storage } = await createProvider(undefined, {
        enhancedSecurity: true,
      });

      await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
        success: true,
        accessToken: "step-up-access",
      });
      expect(mocked.validateToken).toHaveBeenCalledTimes(2);
      expect(storage.setSessionItem).toHaveBeenCalledWith(
        StorageKeys.accessToken,
        "step-up-access",
      );
    });
  });

  describe("authentication results", () => {
    it("does not mark the user as signed in without an access token", async () => {
      mocked.exchangeCodeAsync.mockResolvedValueOnce({ idToken: "id-token" });
      const { auth, storage } = await createProvider();

      await auth.login();

      expect(storage.setSessionItem).toHaveBeenCalledWith(
        StorageKeys.idToken,
        "id-token",
      );
      expect(storage.setSessionItem).not.toHaveBeenCalledWith(
        StorageKeys.accessToken,
        expect.anything(),
      );
      expect(mocked.setIsAuthenticated).not.toHaveBeenCalledWith(true);
    });

    it("reports a non-Error failure as an unknown error", async () => {
      mocked.promptAsync.mockRejectedValueOnce("browser crashed");
      const onError = vi.fn();
      const { auth } = await createProvider({ onError });

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage: "Unknown error",
      });
      expect(onError).toHaveBeenCalledWith(
        { error: "ERR_LOGIN", errorDescription: "Unknown error" },
        {},
        expect.anything(),
      );
    });

    it("logs when the session cannot be fully cleared after a failed write", async () => {
      const { auth, storage } = await createProvider();
      storage.setSessionItem.mockRejectedValue(new Error("write failed"));
      storage.removeSessionItem.mockRejectedValue(new Error("remove failed"));

      await expect(auth.login()).resolves.toEqual({
        success: false,
        errorMessage: "write failed",
      });
      expect(console.error).toHaveBeenCalledWith(
        "Could not fully clear the session after a token write failed.",
      );
      expect(mocked.clearRefreshTimer).toHaveBeenCalled();
      expect(mocked.setIsAuthenticated).toHaveBeenCalledWith(false);
    });

    it.each([
      ["resolves", undefined, undefined],
      ["rejects with an Error", new Error("expired"), "expired"],
      ["rejects with a non-Error", "nope", "Unknown error"],
    ])(
      "runs the scheduled refresh when it %s",
      async (_label, failure, message) => {
        mocked.exchangeCodeAsync.mockResolvedValueOnce({
          accessToken: "access-token",
          idToken: "id-token",
          refreshToken: "refresh-token",
        });
        const onError = vi.fn();
        const { auth } = await createProvider({ onError });

        await auth.login();

        expect(mocked.setRefreshTimer).toHaveBeenCalledWith(
          60,
          expect.any(Function),
        );
        const scheduled = mocked.setRefreshTimer.mock
          .calls[0][1] as () => Promise<void>;
        if (failure !== undefined) {
          mocked.refreshToken.mockRejectedValueOnce(failure);
        }
        onError.mockClear();
        await scheduled();

        expect(mocked.refreshToken).toHaveBeenCalledWith(
          expect.objectContaining({
            domain: "https://example.kinde.com",
            clientId: "client-id",
          }),
        );
        if (message === undefined) {
          expect(onError).not.toHaveBeenCalled();
        } else {
          expect(onError).toHaveBeenCalledWith(
            { error: "ERR_REFRESH", errorDescription: message },
            {},
            expect.anything(),
          );
        }
      },
    );
  });

  describe("step-up", () => {
    it("rejects prompt=none in any case", async () => {
      const { auth } = await createProvider();

      await expect(
        auth.stepUp({ acr: "mfa", prompt: "NONE" } as unknown as StepUpOptions),
      ).rejects.toThrow("stepUp cannot send prompt=none.");
      expect(mocked.promptAsync).not.toHaveBeenCalled();
    });

    it("allows other explicit prompts", async () => {
      const { auth } = await createProvider();

      await expect(
        auth.stepUp({ acr: "mfa", prompt: "login" } as StepUpOptions),
      ).resolves.toMatchObject({ success: true });
    });

    it("drops shared URL parameters that the Expo request does not send", async () => {
      const { AuthRequest } = await import("expo-auth-session");
      vi.spyOn(AuthRequest.prototype, "makeAuthUrlAsync").mockResolvedValueOnce(
        "https://example.kinde.com/oauth2/auth",
      );
      const { auth } = await createProvider();

      await expect(auth.stepUp({ acr: "mfa" })).resolves.toMatchObject({
        success: true,
      });

      const [, options] = mocked.promptAsync.mock.calls[0];
      const url = new URL(options.url!);
      expect(url.searchParams.has("state")).toBe(false);
      expect(url.searchParams.has("client_id")).toBe(false);
      expect(url.searchParams.get("acr_values")).toBe("mfa");
      expect(url.searchParams.get("nonce")).toBe(GENERATED_STEP_UP_NONCE);
    });

    const errorResult = (code: string): AuthSessionResult => {
      const params = { error: code, state: "expo-state" };
      return {
        type: "error",
        error: Object.assign(new Error(code), {
          name: "AuthError",
          code,
          description: "",
          params,
          state: "expo-state",
        }) as AuthError,
        params,
        url: `kinde://redirect?${new URLSearchParams(params)}`,
        errorCode: null,
        authentication: null,
      };
    };

    it("reports the strongest requested level and an empty description", async () => {
      mocked.stepUp.mockResolvedValueOnce({
        url: new URL(
          "https://example.kinde.com/oauth2/auth?acr_values=mfa%20phr&state=expo-state",
        ),
        state: "expo-state",
        nonce: "shared-nonce",
        codeChallenge: "expo-challenge",
        codeVerifier: "shared-verifier",
      });
      mocked.promptAsync.mockResolvedValueOnce(
        errorResult("unmet_authentication_requirements"),
      );
      const errors = await import("./index");
      const { auth } = await createProvider();

      const result = auth.stepUp({ acr: "phr" } as StepUpOptions);

      await expect(result).rejects.toBeInstanceOf(
        errors.UnmetAuthenticationRequirementsError,
      );
      await expect(result).rejects.toMatchObject({
        acr: "phr",
        errorDescription: "",
      });
    });

    it("reports no level when only freshness was requested", async () => {
      mocked.stepUp.mockResolvedValueOnce({
        url: new URL(
          "https://example.kinde.com/oauth2/auth?max_age=0&state=expo-state",
        ),
        state: "expo-state",
        nonce: "shared-nonce",
        codeChallenge: "expo-challenge",
        codeVerifier: "shared-verifier",
      });
      mocked.promptAsync.mockResolvedValueOnce(errorResult("login_required"));
      const errors = await import("./index");
      const { auth } = await createProvider();

      const result = auth.stepUp({ maxAge: 0 });

      await expect(result).rejects.toBeInstanceOf(errors.LoginRequiredError);
      await expect(result).rejects.toMatchObject({ acr: null, maxAge: 0 });
    });

    it("finishes logout when a pending web step-up prompt rejects", async () => {
      vi.stubGlobal("navigator", undefined);
      const popup = createStepUpPopup();
      vi.stubGlobal("window", { open: vi.fn(() => popup) });
      let failPrompt!: (reason: unknown) => void;
      mocked.promptAsync.mockReturnValueOnce(
        new Promise((_, reject) => {
          failPrompt = reject;
        }),
      );
      const { auth } = await createProvider();

      const stepUp = auth.stepUp({ acr: "mfa" });
      await vi.waitFor(() => expect(mocked.promptAsync).toHaveBeenCalled());
      const logout = auth.logout();
      await vi.waitFor(() => expect(popup.closed).toBe(true));
      failPrompt(new Error("window closed"));

      await expect(logout).resolves.toEqual({ success: true });
      expect(mocked.openAuthSessionAsync).toHaveBeenCalledOnce();
      await expect(stepUp).resolves.toMatchObject({ success: false });
    });
  });

  describe("portal", () => {
    it("opens the profile page by default", async () => {
      const { generatePortalUrl } = await import("@kinde/js-utils");
      const { openBrowserAsync } = await import("expo-web-browser");
      const { auth } = await createProvider();

      await auth.portal();

      expect(generatePortalUrl).toHaveBeenCalledWith({
        domain: "https://example.kinde.com",
        subNav: "profile",
        returnUrl: "kinde://redirect",
      });
      expect(openBrowserAsync).toHaveBeenCalledWith("https://example.com/");
    });

    it.each([
      [new Error("portal down"), "portal down"],
      ["nope", "Unknown error"],
    ])("reports portal failures (%s)", async (failure, message) => {
      const { generatePortalUrl } = await import("@kinde/js-utils");
      vi.mocked(generatePortalUrl).mockRejectedValueOnce(failure);
      const onError = vi.fn();
      const { auth } = await createProvider({ onError });

      await auth.portal();

      expect(onError).toHaveBeenCalledWith(
        { error: "ERR_PORTAL", errorDescription: message },
        {},
        expect.anything(),
      );
    });
  });

  describe("logout", () => {
    const tokens =
      (values: Partial<Record<StorageKeys, string>>) =>
      async (key: StorageKeys) =>
        values[key] ?? null;

    it("still revokes the access token when reading the refresh token fails", async () => {
      const { auth, storage } = await createProvider();
      storage.getSessionItem.mockImplementation(async (key) => {
        if (key === StorageKeys.refreshToken) throw new Error("locked");
        return key === StorageKeys.accessToken ? "access-token" : null;
      });

      await expect(auth.logout({ revokeToken: true })).resolves.toEqual({
        success: false,
      });
      expect(mocked.revokeAsync).toHaveBeenCalledTimes(1);
      expect(mocked.revokeAsync).toHaveBeenCalledWith(
        expect.objectContaining({ tokenTypeHint: "access_token" }),
        expect.anything(),
      );
      expect(storage.removeItems).toHaveBeenCalled();
    });

    it("skips revocation when there are no tokens", async () => {
      const { auth } = await createProvider();

      await expect(auth.logout({ revokeToken: true })).resolves.toEqual({
        success: true,
      });
      expect(mocked.revokeAsync).not.toHaveBeenCalled();
    });

    it("reports a failed revocation", async () => {
      const { auth, storage } = await createProvider();
      storage.getSessionItem.mockImplementation(
        tokens({ [StorageKeys.accessToken]: "access-token" }),
      );
      mocked.revokeAsync.mockRejectedValueOnce(new Error("revoke failed"));

      await expect(auth.logout({ revokeToken: true })).resolves.toEqual({
        success: false,
      });
      expect(console.error).toHaveBeenCalledWith(
        "Token revocation failed:",
        expect.any(Error),
      );
      expect(mocked.openAuthSessionAsync).toHaveBeenCalledOnce();
    });

    it("reports a revocation that throws synchronously", async () => {
      const { auth, storage } = await createProvider();
      storage.getSessionItem.mockImplementation(
        tokens({ [StorageKeys.accessToken]: "access-token" }),
      );
      mocked.revokeAsync.mockImplementationOnce(() => {
        throw new Error("sync failure");
      });

      await expect(auth.logout({ revokeToken: true })).resolves.toEqual({
        success: false,
      });
      expect(mocked.openAuthSessionAsync).toHaveBeenCalledOnce();
    });

    it("reports a failed hosted logout", async () => {
      mocked.openAuthSessionAsync.mockRejectedValueOnce(new Error("dismissed"));
      const { auth, storage } = await createProvider();

      await expect(auth.logout()).resolves.toEqual({ success: false });
      expect(storage.removeItems).toHaveBeenCalled();
    });
  });

  describe("token accessors", () => {
    // The provider accepts a token type although the public hook type omits it.
    const decodeIdToken = (auth: KindeAuthHook) =>
      (
        auth.getDecodedToken as unknown as (
          tokenType: "idToken",
        ) => Promise<unknown>
      )("idToken");

    it("decodes the access token by default and the ID token on request", async () => {
      const { jwtDecoder } = await import("@kinde/jwt-decoder");
      const { auth, storage } = await createProvider();
      storage.getSessionItem.mockImplementation(async (key) =>
        key === StorageKeys.accessToken ? "stored-access" : "stored-id",
      );

      await expect(auth.getIdToken()).resolves.toBe("stored-id");
      await auth.getDecodedToken();
      expect(jwtDecoder).toHaveBeenLastCalledWith("stored-access");
      await decodeIdToken(auth);
      expect(jwtDecoder).toHaveBeenLastCalledWith("stored-id");
    });

    it("returns null when there is no token to decode", async () => {
      const { auth } = await createProvider();

      await expect(decodeIdToken(auth)).resolves.toBeNull();
    });

    it.each([
      ["getClaim", ["org_code"]],
      ["getClaims", ["idToken"]],
      ["getCurrentOrganization", []],
      ["getFlag", ["theme"]],
      ["getUserProfile", []],
      ["getPermission", ["read:things"]],
      ["getPermissions", []],
      ["getUserOrganizations", []],
      ["getRoles", []],
      [
        "refreshToken",
        [{ domain: "https://example.kinde.com", clientId: "client-id" }],
      ],
    ] as const)("delegates %s to @kinde/js-utils", async (name, args) => {
      const jsUtils = await import("@kinde/js-utils");
      const delegate = vi.mocked(
        jsUtils[name] as unknown as (...a: unknown[]) => unknown,
      );
      delegate.mockResolvedValueOnce(`${name}-result` as never);
      const { auth } = await createProvider();

      const method = auth[name] as unknown as (
        ...a: unknown[]
      ) => Promise<unknown>;
      await expect(method(...args)).resolves.toBe(`${name}-result`);
      expect(delegate).toHaveBeenCalledWith(...args);
    });
  });
});
