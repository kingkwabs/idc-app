import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { useAuth } from "../lib/auth";
import { employee } from "../test/fixtures";
import { Header } from "./Header";

vi.mock("../lib/auth", () => ({ useAuth: vi.fn() }));

const logout = vi.fn();

function Location() {
  return <p>Current page: {useLocation().pathname}</p>;
}

function signedInAs(user: typeof employee) {
  vi.mocked(useAuth).mockReturnValue({
    user,
    isAuthenticated: true,
    isLoading: false,
    loading: false,
    login: vi.fn(),
    refreshUser: vi.fn(),
    syncUser: vi.fn(),
    logout,
  });
}

beforeEach(() => {
  logout.mockReset();
  signedInAs(employee);
});

it("announces a failed sign-out, preserves the current page, and lets the user retry", async () => {
  const user = userEvent.setup();
  logout.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  logout.mockResolvedValueOnce(undefined);
  render(
    <MemoryRouter initialEntries={["/profile"]}>
      <Header />
      <Location />
    </MemoryRouter>
  );

  await user.click(screen.getByRole("button", { name: "Open account menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Sign out" }));

  expect((await screen.findByRole("alert")).textContent).toContain("Your session may still be active");
  expect(screen.getByText("Current page: /profile")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Retry sign-out" }));

  await waitFor(() => expect(logout).toHaveBeenCalledTimes(2));
  await screen.findByText("Current page: /");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps the account menu accessible during a required password change", () => {
  signedInAs({ ...employee, role: "admin", must_change_password: true });
  render(
    <MemoryRouter>
      <Header />
    </MemoryRouter>
  );
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("button", { name: "Administration" })).toBeNull();
  expect(screen.getByRole("button", { name: "Open account menu" })).toBeTruthy();
});
