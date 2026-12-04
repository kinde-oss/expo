import {
  SessionBase,
  StorageKeys,
  storageSettings,
  splitString,
} from "@kinde/js-utils";

let expoSecureStore: typeof import("expo-secure-store") | undefined = undefined;

async function waitForExpoSecureStore() {
  let tries = 0;
  while (!expoSecureStore && tries < 20) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    tries++;
  }
}

/**
 * Provides an Expo secure storage based session manager implementation.
 * @class ExpoSecureStore
 */
export class ExpoSecureStore<
  V extends string = StorageKeys,
> extends SessionBase<V> {
  asyncStore = true;

  constructor() {
    super();
    this.loadExpoStore();
  }

  private async loadExpoStore() {
    try {
      expoSecureStore = await import("expo-secure-store");
    } catch (error) {
      console.error("Error loading dependency expo storage:", error);
    }
  }

  /**
   * Clears all items from session store.
   * @returns {void}
   */
  async destroySession(): Promise<void> {
    const keys = Object.values(StorageKeys);
    await Promise.all(keys.map((key) => this.removeSessionItem(key)));

    this.notifyListeners();
  }

  /**
   * Sets the provided key-value store to ExpoSecureStore.
   * @param {string} itemKey
   * @param {unknown} itemValue
   * @returns {void}
   */
  async setSessionItem(
    itemKey: V | StorageKeys,
    itemValue: unknown,
  ): Promise<void> {
    if (typeof itemValue !== "string") {
      throw new Error("Item value must be a string");
    }

    await waitForExpoSecureStore();
    await this.removeSessionItem(itemKey);

    const chunks = splitString(
      itemValue,
      Math.min(storageSettings.maxLength, 2048),
    );
    const chunkKeyPrefix = `${storageSettings.keyPrefix}${itemKey}`;
    const writes = await Promise.allSettled(
      chunks.map((splitValue, index) =>
        expoSecureStore!.setItemAsync(`${chunkKeyPrefix}${index}`, splitValue, {
          // iOS: tokens must stay readable when the device is locked (e.g.
          // a refresh firing right after lock), which the default
          // WHEN_UNLOCKED accessibility forbids. THIS_DEVICE_ONLY keeps
          // them out of backups so a restore onto another device never
          // carries a live refresh token with it.
          keychainAccessible:
            expoSecureStore!.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        }),
      ),
    );
    const failedWrite = writes.find((write) => write.status === "rejected");
    if (failedWrite) {
      // A gap can hide later chunks from removeSessionItem().
      const deletions = await Promise.allSettled(
        chunks.map(async (_, index) =>
          expoSecureStore!.deleteItemAsync(`${chunkKeyPrefix}${index}`),
        ),
      );
      if (deletions.some((deletion) => deletion.status === "rejected")) {
        console.warn(
          "[Kinde] SecureStore chunk cleanup was incomplete after a failed write.",
        );
      }
      throw failedWrite.reason;
    }
    this.notifyListeners();
  }

  /**
   * Gets the item for the provided key from the ExpoSecureStore.
   * @param {string} itemKey
   * @returns {unknown | null}
   */
  async getSessionItem(itemKey: V | StorageKeys): Promise<unknown | null> {
    await waitForExpoSecureStore();

    const chunks = [];
    let index = 0;

    let chunk = await expoSecureStore!.getItemAsync(
      `${storageSettings.keyPrefix}${String(itemKey)}${index}`,
    );

    while (chunk !== null) {
      chunks.push(chunk);
      index++;

      chunk = await expoSecureStore!.getItemAsync(
        `${storageSettings.keyPrefix}${String(itemKey)}${index}`,
      );
    }

    return chunks.join("") || null;
  }

  /**
   * Removes the item for the provided key from the ExpoSecureStore.
   * @param {string} itemKey
   * @returns {void}
   */
  async removeSessionItem(itemKey: V | StorageKeys): Promise<void> {
    await waitForExpoSecureStore();

    // Count every chunk before deleting any, so a read failure part-way
    // through (e.g. the keychain locking) leaves the stored value whole
    // instead of stripped of its leading chunks.
    let count = 0;
    while (
      (await expoSecureStore!.getItemAsync(
        `${storageSettings.keyPrefix}${String(itemKey)}${count}`,
      )) !== null
    ) {
      count++;
    }

    for (let index = 0; index < count; index++) {
      await expoSecureStore!.deleteItemAsync(
        `${storageSettings.keyPrefix}${String(itemKey)}${index}`,
      );
    }

    this.notifyListeners();
  }
}
