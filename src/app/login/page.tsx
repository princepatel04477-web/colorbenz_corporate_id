"use client";

import React, { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";
  // Only allow same-site relative redirects after sign-in.
  const safeNext =
    nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";

  const [mode, setMode] = useState<"signin" | "setup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const endpoint = mode === "signin" ? "/api/auth/sign-in" : "/api/auth/setup";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(mode === "setup" ? { fullName: fullName.trim(), setupCode } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Authentication failed.");
        return;
      }
      if (data.signedIn === false) {
        setMode("signin");
        setError("Your account is ready. Sign in with your new password.");
        return;
      }
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F5F1] px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#23563F] text-xs font-semibold text-white">
            CB
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#1B201C]">
              Colorbenz ID Cards
            </h1>
            <p className="text-xs text-[#545C56]">
              Print production &amp; workspace administration
            </p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-md border border-[#D8DED7] bg-[#F6F5F1] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`min-h-[38px] rounded text-sm font-medium transition-colors ${
              mode === "signin"
                ? "bg-white text-[#1B201C] border border-[#D8DED7]"
                : "text-[#545C56] hover:text-[#1B201C]"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("setup");
              setError(null);
            }}
            className={`min-h-[38px] rounded text-sm font-medium transition-colors ${
              mode === "setup"
                ? "bg-white text-[#1B201C] border border-[#D8DED7]"
                : "text-[#545C56] hover:text-[#1B201C]"
            }`}
          >
            First-time setup
          </button>
        </div>

        <p className="mb-4 text-xs text-[#545C56]">
          {mode === "signin"
            ? "Company admins get their login from Colorbenz or from an invitation link."
            : "Only for the first Colorbenz admin. You need the setup code from the server configuration."}
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}


        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "setup" && (
            <div>
              <label
                htmlFor="setup-code"
                className="mb-1.5 block text-sm font-medium text-[#1B201C]"
              >
                Setup code
              </label>
              <input
                id="setup-code"
                type="password"
                required
                autoComplete="off"
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
              />
            </div>
          )}

          {mode === "setup" && (
            <div>
              <label
                htmlFor="full-name"
                className="mb-1.5 block text-sm font-medium text-[#1B201C]"
              >
                Full name
              </label>
              <input
                id="full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Rivera"
                className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/60 focus:border-[#23563F] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-[#1B201C]"
            >
              Work email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@company.com"
              className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/60 focus:border-[#23563F] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-[#1B201C]"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === "setup" ? 8 : 1}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/60 focus:border-[#23563F] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-md bg-[#23563F] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1B4432] disabled:opacity-60"
          >
            {loading
              ? "Working..."
              : mode === "signin"
                ? "Sign in"
                : "Create admin account"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F6F5F1]" />}>
      <LoginForm />
    </Suspense>
  );
}
