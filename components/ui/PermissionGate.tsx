"use client";

import React from "react";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import { restrictedTooltip, WorkspaceCapability } from "@/lib/permissions/rbac";

export function PermissionGate({
  capability,
  workspaceId,
  fallback = null,
  showDisabledWrapper = false,
  children,
}: {
  capability: WorkspaceCapability;
  workspaceId?: string;
  fallback?: React.ReactNode;
  showDisabledWrapper?: boolean;
  children: React.ReactNode;
}) {
  const { can, loading } = useWorkspacePermissions(workspaceId);
  if (loading) return null;
  if (can(capability)) return <>{children}</>;
  if (showDisabledWrapper) {
    return (
      <span
        className="inline-flex cursor-not-allowed opacity-50"
        title={restrictedTooltip(capability)}
        aria-disabled="true"
      >
        <span className="pointer-events-none">{children}</span>
      </span>
    );
  }
  return <>{fallback}</>;
}
