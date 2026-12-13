"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ThemeToggle } from "@/lib/theme";
import "./login.css";
import { Button, Input, Modal } from "@/components/ui/primitives";

const InvoicePipelineHero = dynamic(
  () => import("@/components/ui/InvoicePipelineHero").then((module) => module.InvoicePipelineHero),
  { ssr: false, loading: () => <div className="login-pipeline-fallback" aria-hidden="true" /> },
);

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  full_name: z.string().optional(),
  workspace_name: z.string().optional(),
});

type AuthFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { user, login, registerUser } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<AuthFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", full_name: "", workspace_name: "" },
  });

  useEffect(() => {
    if (user) router.replace("/dashboard");
  }, [user, router]);

  const onSubmit = async (values: AuthFormValues) => {
    setError(null);
    try {
      if (mode === "register") {
        if (!values.full_name?.trim() || !values.workspace_name?.trim()) {
          setError("Full name and company workspace name are required.");
          return;
        }
        if (values.password.length < 8) {
          setError("Password must be at least 8 characters.");
          return;
        }
        await registerUser(
          values.email,
          values.password,
          values.full_name.trim(),
          values.workspace_name.trim()
        );
      } else {
        await login(values.email, values.password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const fillDemoCredentials = () => {
    setMode("login");
    setValue("email", "demo@northstarcomponents.in", { shouldValidate: true });
    setValue("password", "ChangeMe-Demo-2026!", { shouldValidate: true });
  };

  return (
    <main className="login-layout">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="login-stage" aria-label="FirstPass introduction">
        <Link href="/" className="fp-brand" aria-label="FirstPass home">
          <span className="fp-brand-mark"><span /><span /><span /></span><strong>first<span>pass</span><i>.</i></strong>
        </Link>
        <div className="login-stage-image"><InvoicePipelineHero /></div>
        <div className="login-stage-copy">
          <h1>Get invoices ready for submission.</h1>
          <p>Match purchase orders, trace invoice fields to their source, and resolve buyer exceptions in one workspace.</p>
        </div>
      </section>

      <section className="login-auth" aria-labelledby="login-heading">
        <div className="login-auth-content">
          <div className="mb-6">
            <h2 id="login-heading" className="login-heading">
              {mode === "login" ? "Sign in to FirstPass" : "Create supplier workspace"}
            </h2>
            <p className="login-description">
              {mode === "login"
                ? "Enter your workspace credentials to continue."
                : "Register your email to provision an isolated workspace."}
            </p>
          </div>

          <div className="login-form-main">
            <div className="login-mode" aria-label="Account options">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                aria-pressed={mode === "login"}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                aria-pressed={mode === "register"}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="login-fields">
              {error && (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {mode === "register" && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Full Name
                    </label>
                    <Input placeholder="Nikitha Kunapareddy" {...register("full_name")} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Workspace / Company Name
                    </label>
                    <Input placeholder="Acme Precision Supplies" {...register("workspace_name")} />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Work Email
                </label>
                <Input type="email" aria-label="Email" autoComplete="username" placeholder="you@company.in" {...register("email")} />
                {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => setForgotOpen(true)}
                      className="text-[11px] font-medium text-[#3568F5] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    aria-label="Password"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    placeholder={mode === "register" ? "Minimum 8 characters" : "Enter password"}
                    className="pr-10"
                    {...register("password")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
                )}
              </div>

              <Button type="submit" className="w-full bg-[#3568F5] hover:bg-blue-700" size="lg" disabled={isSubmitting}>
                {mode === "register" ? <UserPlus className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                {isSubmitting
                  ? "Authenticating..."
                  : mode === "register"
                    ? "Create Workspace"
                    : "Sign in to Workspace"}
              </Button>
            </form>

            <div className="login-demo">
              <div className="login-demo-heading">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Demo Workspace
                </span>
                <button
                  type="button"
                  onClick={fillDemoCredentials}
                  className="font-semibold text-[#5548E8] hover:underline dark:text-indigo-400"
                >
                  Fill demo credentials
                </button>
              </div>
              <p className="mt-1.5 leading-relaxed">
                <code>demo@northstarcomponents.in</code> / <code>ChangeMe-Demo-2026!</code>
              </p>
            </div>
          </div>
        </div>
      </section>

      <Modal open={forgotOpen} onClose={() => setForgotOpen(false)} title="Password Reset">
        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <p>
            In production with Supabase Auth, password reset emails are dispatched via Supabase
            Recovery. In local development mode, use the demo credentials or register a new local
            account on the Create Account tab.
          </p>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setForgotOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </main>
  );
}
