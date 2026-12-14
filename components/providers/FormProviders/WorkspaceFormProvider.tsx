"use client";

import React, { createContext, useContext, useState } from "react";
import type { Space, Workspace } from "@/types/domain";

export interface WorkspaceFormData {
  id?: string;
  name: string;
  createdAt: string;
  desc: string;
  description?: string;
  isPrivate: boolean;
  icon: Array<{ activeColor?: string; selectedIconName: string }>;
  filtersState: {
    isOpen: boolean;
    searchQuery: string;
    assignedToMe: boolean;
    assignedTo: string[];
    statuses: string[];
  };
}

type WorkspaceFormUpdater =
  | WorkspaceFormData
  | ((prevState: WorkspaceFormData & Workspace & Space) => object);

interface WorkspaceFormContextValue {
  formData: WorkspaceFormData;
  setFormData: (updater: WorkspaceFormUpdater) => void;
  error: boolean;
  setError: React.Dispatch<React.SetStateAction<boolean>>;
}

const WorkspaceFormContext = createContext<WorkspaceFormContextValue | null>(null);

export const WorkspaceFormProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [formData, setFormDataState] = useState<WorkspaceFormData>({
    name: "",
    createdAt: new Date().toISOString(),
    desc: "",
    isPrivate: false,
    icon: [{ activeColor: "indigo-500", selectedIconName: "" }],
    filtersState: {
      isOpen: false,
      searchQuery: "",
      assignedToMe: false,
      assignedTo: [],
      statuses: ["To do", "In Progress"],
    },
  });

  const [error, setError] = useState(false);

  const setFormData = (updater: WorkspaceFormUpdater) => {
    setFormDataState((prev) => {
      if (typeof updater === "function") {
        const next = updater(prev as WorkspaceFormData & Workspace & Space);
        return { ...prev, ...next };
      }
      return updater;
    });
  };

  return (
    <WorkspaceFormContext.Provider
      value={{
        formData,
        setFormData,
        error,
        setError,
      }}
    >
      {children}
    </WorkspaceFormContext.Provider>
  );
};

export const useWorkspaceFormContext = () => {
  const context = useContext(WorkspaceFormContext);
  if (!context) {
    throw new Error(
      "useFormContext must be used within a WorkspaceFormProvider"
    );
  }
  return context;
};
