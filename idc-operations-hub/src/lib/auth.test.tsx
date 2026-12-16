import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { employee } from "../test/fixtures";
import { ApiError, fetchCurrentUser, logoutUser } from "./api";
import { AuthProvider, useAuth } from "./auth";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  fetchCurrentUser: vi.fn(),
  logoutUser: vi.fn(),
}));

function Account() {
  const { user, logout } = useAuth();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <p>{user?.email || "Signed out"}</p>
      <button onClick={() => void logout().catch(() => setFailed(true))}>Sign out</button>
      {failed ? <p role="alert">Sign-out failed</p> : null}
    </>
  );
}

describe("session logout", () => {
  beforeEach(() => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ user: employee });
    vi.mocked(logoutUser).mockReset();
  });

  it.each([
    ["network failure", new TypeError("Failed to fetch")],
    ["server error", new ApiError(500, { error: "unavailable" })],
    ["CSRF rejection", new ApiError(403, { error: "invalid_csrf" })],
  ])("preserves the authenticated user after %s", async (_label, error) => {
    vi.mocked(logoutUser).mockRejectedValue(error);
    render(<AuthProvider><Account /></AuthProvider>);
    await screen.findByText(employee.email);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await screen.findByRole("alert");
    expect(logoutUser).toHaveBeenCalledOnce();
    expect(screen.getByText(employee.email)).toBeTruthy();
    expect(screen.queryByText("Signed out")).toBeNull();
  });

  it("waits for server confirmation before clearing the user", async () => {
    let confirmLogout!: (value: { message: string }) => void;
    vi.mocked(logoutUser).mockReturnValue(new Promise((resolve) => { confirmLogout = resolve; }));
    render(<AuthProvider><Account /></AuthProvider>);
    await screen.findByText(employee.email);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByText(employee.email)).toBeTruthy();

    confirmLogout({ message: "Signed out" });
    await screen.findByText("Signed out");
    expect(screen.queryByText(employee.email)).toBeNull();
  });

  it("clears the user when the server confirms the session is already invalid", async () => {
    vi.mocked(logoutUser).mockRejectedValue(new ApiError(401, { error: "unauthorized" }));
    render(<AuthProvider><Account /></AuthProvider>);
    await screen.findByText(employee.email);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await screen.findByText("Signed out");
    expect(screen.queryByText(employee.email)).toBeNull();
  });
});
