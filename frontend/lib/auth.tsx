"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch, getStoredToken, setSelectedWorkspace, setStoredToken } from "@/lib/api";
import { UserProfile } from "@/types";

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  registerUser: (
    email: string,
    password: string,
    fullName: string,
    workspaceName: string
  ) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const qc = useQueryClient();

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const profile = await apiFetch<UserProfile>("/api/v1/auth/me").catch((error) => {
        if (!(error instanceof ApiError) || error.status !== 403) throw error;
        setSelectedWorkspace(null);
        return apiFetch<UserProfile>("/api/v1/auth/me");
      });
      setUser(profile);
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch<{ access_token: string; user: UserProfile }>(
        "/api/v1/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        }
      );
      qc.clear();
      setStoredToken(res.access_token);
      setUser(res.user);
      router.push("/dashboard");
    },
    [router, qc]
  );

  const registerUser = useCallback(
    async (email: string, password: string, fullName: string, workspaceName: string) => {
      const res = await apiFetch<{ access_token: string; user: UserProfile }>(
        "/api/v1/auth/register",
        {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
            full_name: fullName,
            workspace_name: workspaceName,
          }),
        }
      );
      qc.clear();
      setStoredToken(res.access_token);
      setUser(res.user);
      router.push("/dashboard");
    },
    [router, qc]
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    qc.clear();
    setUser(null);
    router.push("/login");
  }, [router, qc]);

  return (
    <AuthContext.Provider value={{ user, loading, login, registerUser, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
