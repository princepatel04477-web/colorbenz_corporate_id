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

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function switchMode(next: "signin" | "signup") {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const endpoint = mode === "signin" ? "/api/auth/sign-in" : "/api/auth/sign-up";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(mode === "signup"
            ? { fullName: fullName.trim(), companyName: companyName.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Authentication failed.");
        return;
      }
      if (mode === "signup") {
        setMode("signin");
        setPassword("");
        setNotice(
          "Your request was sent to Colorbenz. You can sign in here once they approve your account."
        );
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
            onClick={() => switchMode("signin")}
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
            onClick={() => switchMode("signup")}
            className={`min-h-[38px] rounded text-sm font-medium transition-colors ${
              mode === "signup"
                ? "bg-white text-[#1B201C] border border-[#D8DED7]"
                : "text-[#545C56] hover:text-[#1B201C]"
            }`}
          >
            Sign up
          </button>
        </div>

        <p className="mb-4 text-xs text-[#545C56]">
          {mode === "signin"
            ? "New here? Choose Sign up to ask for an account."
            : "Colorbenz checks every new account. You can sign in once yours is approved."}
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-4 rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]"
          >
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" && (
            <>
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
                  maxLength={160}
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/60 focus:border-[#23563F] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="company-name"
                  className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                >
                  Company name
                </label>
                <input
                  id="company-name"
                  type="text"
                  required
                  maxLength={120}
                  autoComplete="organization"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Your company"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/60 focus:border-[#23563F] focus:outline-none"
                />
              </div>
            </>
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
              minLength={mode === "signup" ? 8 : 1}
              maxLength={mode === "signup" ? 72 : undefined}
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
                : "Sign up"}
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
