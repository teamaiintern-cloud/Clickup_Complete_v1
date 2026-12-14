"use client";

import React from "react";
import dynamic from "next/dynamic";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { Toaster } from "sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import queryClient from "@/lib/react-query";
import { DataProvider } from "@/components/providers/DataProvider/DataProvider";
import { UserProvider } from "@/components/providers/DataProvider/UserDataProvider";
import { WorkspaceFormProvider } from "@/components/providers/FormProviders/WorkspaceFormProvider";
import { TaskFormProvider } from "@/components/providers/FormProviders/TaskFormProvider";
import { UserProfileFormProvider } from "@/components/providers/FormProviders/UserProfileFormProvider";
import { ThemeProvider, useTheme } from "@/components/providers/ThemeProvider/ThemeProvider";
import { AuthGuard } from "@/features/auth/components/AuthGuard";

const ReactQueryDevtools =
  process.env.NODE_ENV === "development"
    ? dynamic(
        () =>
          import("@tanstack/react-query-devtools").then(
            (mod) => mod.ReactQueryDevtools
          ),
        { ssr: false }
      )
    : () => null;

function ThemedToaster() {
  const { mode } = useTheme();
  return (
    <Toaster
      theme={mode}
      position="bottom-right"
      closeButton
      richColors
      toastOptions={{
        className:
          "!bg-cu-elevated !text-cu-text !border !border-cu-border !shadow-cu-3 !text-xs",
      }}
    />
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={220} skipDelayDuration={120}>
          <QueryClientProvider client={queryClient}>
            <UserProvider>
              <AuthGuard>
                <WorkspaceFormProvider>
                  <TaskFormProvider>
                    <UserProfileFormProvider>
                      <DataProvider>{children}</DataProvider>
                    </UserProfileFormProvider>
                  </TaskFormProvider>
                </WorkspaceFormProvider>
              </AuthGuard>
            </UserProvider>
            <ThemedToaster />
            {process.env.NODE_ENV === "development" ? (
              <ReactQueryDevtools initialIsOpen={false} />
            ) : null}
          </QueryClientProvider>
        </TooltipProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
