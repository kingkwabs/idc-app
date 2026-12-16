import { useState } from "react";
import {
  FileText,
  LoaderCircle,
  LogOut,
  Search,
  Settings2,
  Users,
  BookOpen,
  LayoutDashboard,
  ReceiptText,
  UsersRound,
  Warehouse,
  ShieldCheck,
  User,
  UserCircle,
} from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../lib/auth";
import { HubBrand } from "./HubLayout";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

const destinations = [
  { name: "Dashboard", path: "/", icon: LayoutDashboard },
  { name: "Transactions", path: "/transactions", icon: ReceiptText },
  { name: "Clients", path: "/clients", icon: UsersRound },
  { name: "Suppliers", path: "/suppliers", icon: Warehouse },
];

function AdminMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="hub-tool" aria-label="Administration" title="Administration">
          <Settings2 size={17} />
          <span>Admin</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to="/employees">
            <Users />
            Employees
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/quickbooks">
            <BookOpen />
            QuickBooks
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Header() {
  const { user, logout } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutFailed(false);
      navigate("/", { replace: true });
    } catch {
      setLogoutFailed(true);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      <header className="hub-header">
        <Link to="/" aria-label="Go to dashboard">
          <HubBrand />
        </Link>
        {!user?.must_change_password && (
          <nav className="hub-nav" aria-label="Main navigation">
            {destinations.map(({ name, path, icon: Icon }) => (
              <NavLink key={path} to={path} end={path === "/"}>
                <Icon size={17} aria-hidden="true" />
                {name}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="hub-tools">
          {!user?.must_change_password && (
            <>
              {user?.role === "admin" && <AdminMenu />}
              <button
                type="button"
                className="hub-tool"
                aria-label="Search transactions"
                title="Search transactions"
                onClick={() =>
                  navigate("/transactions" + (location.pathname === "/transactions" ? location.search : ""), {
                    state: { focusSearch: true },
                  })
                }
              >
                <Search size={18} aria-hidden="true" />
              </button>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="hub-tool hub-account"
                aria-label="Open account menu"
                title={user?.name}
              >
                {user ? getInitials(user.name) : <User aria-hidden="true" size={17} />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="truncate text-sm font-medium leading-none">
                    {user?.name} · <span className="capitalize">{user?.role}</span>
                  </p>
                  <p className="truncate text-xs font-normal leading-none text-muted-foreground">
                    {user?.email}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/profile")}>
                <UserCircle aria-hidden="true" />
                My profile
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/privacy-policy")}>
                <ShieldCheck aria-hidden="true" />
                Privacy policy
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/eula")}>
                <FileText aria-hidden="true" />
                EULA
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => void handleLogout()}
                disabled={isLoggingOut}
                className="text-destructive focus:text-destructive"
              >
                {isLoggingOut ? (
                  <LoaderCircle aria-hidden="true" className="animate-spin" />
                ) : (
                  <LogOut aria-hidden="true" />
                )}
                {isLoggingOut ? "Signing out..." : "Sign out"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {logoutFailed ? (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-secondary px-4 py-3 text-sm sm:px-6"
        >
          <p className="text-destructive">We could not confirm sign-out. Your session may still be active.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? "Signing out..." : "Retry sign-out"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
