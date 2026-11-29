import {
  clearInsecureStorage,
  getInsecureStorage,
  LocalStorage,
  MemoryStorage,
  SessionManager,
  setInsecureStorage,
  StorageKeys,
  storageSettings,
} from "@kinde/js-utils";
import type { DiscoveryDocument } from "expo-auth-session";
import { maybeCompleteAuthSession } from "expo-web-browser";
import type { AuthSessionOpenOptions } from "expo-web-browser";
import { ExpoSecureStore } from "./storage/ExpoSecureStore";

type WebWindowLike = {
  localStorage?: {
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  };
};

type ExpoSecureStoreConstructor = new () => SessionManager;

type StorageFactoryOptions = {
  platformOS: string;
  windowObject?: WebWindowLike;
  loadExpoSecureStore?: () => Promise<ExpoSecureStoreConstructor>;
};

type RemoteLogoutOptions = {
  discovery: Pick<DiscoveryDocument, "endSessionEndpoint"> | null;
  redirectUri: string;
  openAuthSession: (
    url: string,
    redirectUri: string,
    options?: AuthSessionOpenOptions,
  ) => Promise<unknown>;
  browserOptions?: AuthSessionOpenOptions;
};

const STORAGE_TEST_KEY = "__kinde_storage_test__";

const defaultLoadExpoSecureStore =
  async (): Promise<ExpoSecureStoreConstructor> => ExpoSecureStore;

export const canUseLocalStorage = (windowObject?: WebWindowLike): boolean => {
  if (!windowObject?.localStorage) {
    return false;
  }

  try {
    windowObject.localStorage.setItem(STORAGE_TEST_KEY, "test");
    windowObject.localStorage.removeItem(STORAGE_TEST_KEY);
    return true;
  } catch {
    return false;
  }
};

export const completePendingWebAuthSession = (
  platformOS: string,
  windowObject?: unknown,
): void => {
  if (platformOS === "web" && windowObject != null) {
    maybeCompleteAuthSession();
  }
};

const resetInsecureStorage = (): void => {
  clearInsecureStorage();
  storageSettings.useInsecureForRefreshToken = false;
};

export const createSessionStorage = async ({
  platformOS,
  windowObject,
  loadExpoSecureStore = defaultLoadExpoSecureStore,
}: StorageFactoryOptions): Promise<SessionManager> => {
  resetInsecureStorage();

  if (platformOS === "web") {
    const memoryStorage = new MemoryStorage();

    if (canUseLocalStorage(windowObject)) {
      // The provider passes the real browser window in production, and
      // @kinde/js-utils LocalStorage reads from the global localStorage.
      setInsecureStorage(new LocalStorage());
      storageSettings.useInsecureForRefreshToken = true;
      return memoryStorage;
    }

    console.warn(
      "[Kinde] localStorage is unavailable; using in-memory storage only for this session.",
    );
    return memoryStorage;
  }

  const ExpoStore = await loadExpoSecureStore();
  return new ExpoStore();
};

export const persistRefreshToken = async (
  storage: SessionManager,
  refreshToken: string | null | undefined,
): Promise<void> => {
  if (!refreshToken) {
    await clearPersistedRefreshToken(storage);
    return;
  }

  const insecureStorage = getInsecureStorage();
  if (storageSettings.useInsecureForRefreshToken && insecureStorage) {
    await insecureStorage.setSessionItem(
      StorageKeys.refreshToken,
      refreshToken,
    );
    return;
  }

  await storage.setSessionItem(StorageKeys.refreshToken, refreshToken);
};

export const clearPersistedRefreshToken = async (
  storage: SessionManager,
): Promise<void> => {
  const stores = [storage];
  const insecureStorage = getInsecureStorage();
  if (insecureStorage && insecureStorage !== storage) {
    stores.push(insecureStorage);
  }

  const removals = await Promise.allSettled(
    stores.map(async (store) =>
      store.removeSessionItem(StorageKeys.refreshToken),
    ),
  );
  const failedRemoval = removals.find((result) => result.status === "rejected");
  if (failedRemoval) throw failedRemoval.reason;
};

export const getPersistedRefreshToken = async (
  storage: SessionManager,
): Promise<string | null> => {
  const insecureStorage = getInsecureStorage();
  if (storageSettings.useInsecureForRefreshToken && insecureStorage) {
    const token = await insecureStorage.getSessionItem(
      StorageKeys.refreshToken,
    );
    return typeof token === "string" ? token : null;
  }

  const token = await storage.getSessionItem(StorageKeys.refreshToken);
  return typeof token === "string" ? token : null;
};

export const performRemoteLogout = async ({
  discovery,
  redirectUri,
  openAuthSession,
  browserOptions,
}: RemoteLogoutOptions): Promise<void> => {
  if (discovery?.endSessionEndpoint) {
    const logoutUrl = new URL(discovery.endSessionEndpoint);
    logoutUrl.searchParams.set("redirect", redirectUri);
    await openAuthSession(logoutUrl.toString(), redirectUri, browserOptions);
  }
};
