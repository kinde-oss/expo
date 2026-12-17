import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { useKindeAuth, useKindeAuthContext } from "./useKindeAuth";
import type { KindeAuthHook } from "./useKindeAuth";

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useContext: vi.fn() };
});

vi.mock("./KindeAuthProvider", () => ({ KindeAuthContext: {} }));

describe("useKindeAuth", () => {
  it("returns the provider context", () => {
    const context = { isAuthenticated: true } as KindeAuthHook;
    vi.mocked(React.useContext).mockReturnValue(context);

    expect(useKindeAuth()).toBe(context);
    expect(useKindeAuthContext()).toBe(context);
  });

  it("throws when used outside a KindeAuthProvider", () => {
    vi.mocked(React.useContext).mockReturnValue(undefined);

    expect(() => useKindeAuth()).toThrow(
      "useKindeAuth must be used within a KindeAuthProvider",
    );
  });
});
