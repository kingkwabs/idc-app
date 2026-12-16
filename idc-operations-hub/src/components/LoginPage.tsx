import { useState, type FormEvent } from "react";
import { LoaderCircle, LockKeyhole } from "lucide-react";
import { Link } from "react-router-dom";
import { HubBrand } from "./HubLayout";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface LoginPageProps {
  onSuccess?: () => void;
}

function getLoginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return "Enter a valid company email address and try again.";
    if (error.status === 401) return "The email or password you entered is incorrect.";
    if (error.status === 429) return "Too many sign-in attempts. Please wait and try again.";
  }
  return "We could not sign you in. Check your connection and try again.";
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login(email.trim(), password);
      onSuccess?.();
    } catch (loginError) {
      setError(getLoginErrorMessage(loginError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="hub-signin">
      <section className="relative grid w-full max-w-5xl items-center gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="text-white">
          <HubBrand />
          <h2 className="mt-4 text-4xl font-medium tracking-tight sm:text-5xl">Operations hub</h2>
          <img className="hub-art-fan hidden w-96 lg:block" src="/hub/fan.svg" alt="" />
        </div>
        <Card className="rounded-[var(--hub-radius)] border-0 p-3">
          <CardHeader className="space-y-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-muted/60">
              <LockKeyhole aria-hidden="true" className="h-5 w-5 text-foreground" />
            </div>
            <div className="space-y-2">
              <CardTitle as="h1" className="text-2xl tracking-tight">
                Welcome back
              </CardTitle>
              <CardDescription>Use your company email and password to sign in.</CardDescription>
            </div>
          </CardHeader>

          <CardContent>
            <form className="space-y-5" onSubmit={handleSubmit} noValidate>
              {error && (
                <Alert variant="destructive" id="login-error">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label htmlFor="login-email">Email address</Label>
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoFocus
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "login-error" : undefined}
                  placeholder="name@idcenergy.co"
                  className="h-11"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="login-password">Password</Label>
                <Input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "login-error" : undefined}
                  className="h-11"
                />
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={isSubmitting || !email || !password}
              >
                {isSubmitting && <LoaderCircle aria-hidden="true" className="animate-spin" />}
                {isSubmitting ? "Signing in..." : "Sign in"}
              </Button>
            </form>

            <nav
              aria-label="Legal"
              className="mt-6 flex justify-center gap-5 border-t border-border pt-5 text-xs text-muted-foreground"
            >
              <Link
                className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                to="/privacy-policy"
              >
                Privacy Policy
              </Link>
              <Link
                className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                to="/eula"
              >
                EULA
              </Link>
            </nav>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
