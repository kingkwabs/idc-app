import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";

import { Header } from "./components/Header";
import { LegalPage } from "./components/LegalPage";
import { LoginPage } from "./components/LoginPage";
import { QuickBooksDisconnectedPage } from "./components/QuickBooksDisconnectedPage";
import { HubSurface } from "./components/HubLayout";
import { Toaster } from "./components/ui/sonner";
import { useAuth } from "./lib/auth";

const TransactionWorkspace = lazy(() => import("./components/TransactionWorkspace"));
const TransactionDetail = lazy(() =>
  import("./components/TransactionDetail").then(({ TransactionDetail }) => ({ default: TransactionDetail }))
);
const CreateTransactionModal = lazy(() =>
  import("./components/CreateTransactionModal").then(({ CreateTransactionModal }) => ({
    default: CreateTransactionModal,
  }))
);
const ClientsPage = lazy(() =>
  import("./components/ClientsPage").then(({ ClientsPage }) => ({ default: ClientsPage }))
);
const ClientDetailPage = lazy(() =>
  import("./components/ClientDetailPage").then(({ ClientDetailPage }) => ({ default: ClientDetailPage }))
);
const SuppliersPage = lazy(() =>
  import("./components/SuppliersPage").then(({ SuppliersPage }) => ({ default: SuppliersPage }))
);
const SupplierDetailPage = lazy(() =>
  import("./components/SupplierDetailPage").then(({ SupplierDetailPage }) => ({
    default: SupplierDetailPage,
  }))
);
const EmployeesPage = lazy(() =>
  import("./components/EmployeesPage").then(({ EmployeesPage }) => ({ default: EmployeesPage }))
);
const ProfilePage = lazy(() =>
  import("./components/ProfilePage").then(({ ProfilePage }) => ({ default: ProfilePage }))
);
const QuickBooksSettingsPage = lazy(() =>
  import("./components/QuickBooksSettingsPage").then(({ QuickBooksSettingsPage }) => ({
    default: QuickBooksSettingsPage,
  }))
);

function PageLoading() {
  return (
    <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-white" role="status">
      <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
      Loading workspace...
    </div>
  );
}

function SessionLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6" role="status">
      <div className="flex flex-col items-center gap-5 text-center">
        <img src="/idce_logo.avif" alt="IDC Energy" className="h-14 w-auto" />
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin text-primary" />
          Securing your workspace...
        </div>
      </div>
    </main>
  );
}

function AdminOnly({ isAdmin, children }: { isAdmin: boolean; children: ReactNode }) {
  return isAdmin ? children : <Navigate to="/" replace />;
}

function getTransactionReturnPath(value?: string): string {
  if (
    /^\/(?:transactions)?(?:\?.*)?$/.test(value || "") ||
    /^\/(?:clients|suppliers)\/\d+$/.test(value || "")
  ) {
    return value || "/transactions";
  }
  return "/transactions";
}

function SettingsSurface({ children }: { children: ReactNode }) {
  return (
    <HubSurface className="hub-settings">
      <div className="hub-panel">{children}</div>
    </HubSurface>
  );
}

export default function App() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const path = location.pathname;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const isPublicLegalRoute = path === "/privacy-policy" || path === "/eula";

  if (isPublicLegalRoute) {
    return <LegalPage kind={path === "/privacy-policy" ? "privacy" : "eula"} />;
  }

  if (path === "/quickbooks/disconnected") {
    return <QuickBooksDisconnectedPage />;
  }

  if (isLoading) return <SessionLoading />;
  if (!isAuthenticated || !user) return <LoginPage />;

  if (user.must_change_password && path !== "/profile") {
    return <Navigate to="/profile" replace />;
  }

  const transactionReturnState = location.state as {
    transactionReturnTo?: string;
    transactionBackLabel?: string;
  } | null;
  const requestedTransactionReturnTo = transactionReturnState?.transactionReturnTo;
  const transactionReturnTo = getTransactionReturnPath(requestedTransactionReturnTo);
  const transactionBackLabel =
    transactionReturnTo.split("?")[0] === "/"
      ? "Recent transactions"
      : transactionReturnTo.startsWith("/transactions")
      ? "All transactions"
      : transactionReturnState?.transactionBackLabel?.trim() || "Related record";

  const isAdmin = user.role === "admin";

  return (
    <div className="hub-shell">
      <Header />
      <main>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route
              path="/"
              element={<TransactionWorkspace mode="recent" onCreate={() => setIsModalOpen(true)} />}
            />
            <Route
              path="/transactions"
              element={<TransactionWorkspace mode="all" onCreate={() => setIsModalOpen(true)} />}
            />
            <Route
              path="/transactions/:id"
              element={
                <TransactionDetail
                  onBack={() => navigate(transactionReturnTo)}
                  backLabel={transactionBackLabel}
                />
              }
            />
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/clients/:id" element={<ClientDetailPage />} />
            <Route path="/suppliers" element={<SuppliersPage />} />
            <Route path="/suppliers/:id" element={<SupplierDetailPage />} />
            <Route
              path="/employees"
              element={
                <AdminOnly isAdmin={isAdmin}>
                  <SettingsSurface>
                    <EmployeesPage />
                  </SettingsSurface>
                </AdminOnly>
              }
            />
            <Route
              path="/quickbooks"
              element={
                <AdminOnly isAdmin={isAdmin}>
                  <SettingsSurface>
                    <QuickBooksSettingsPage userRole={user.role} />
                  </SettingsSurface>
                </AdminOnly>
              }
            />
            <Route
              path="/profile"
              element={
                <SettingsSurface>
                  <ProfilePage />
                </SettingsSurface>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>

      {isModalOpen && (
        <Suspense fallback={null}>
          <CreateTransactionModal
            isOpen
            onClose={() => setIsModalOpen(false)}
            onSubmit={({ createdId }) => {
              setIsModalOpen(false);
              const returnTo = path === "/transactions" ? "/transactions" : "/";
              navigate(`/transactions/${createdId}`, {
                state: { transactionReturnTo: returnTo + location.search, transactionTab: "documents" },
              });
            }}
          />
        </Suspense>
      )}

      <Toaster />
    </div>
  );
}
