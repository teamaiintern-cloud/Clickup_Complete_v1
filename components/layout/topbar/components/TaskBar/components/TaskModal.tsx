"use client";
import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import ButtonAiResults from "@/components/layout/topbar/components/TaskBar/components/components/ButtonAiResults";
import { TaskModalProps } from "@/types/navigation";
import { Icons } from "@/icons/icons";
import { useUserProfile } from "@/hooks/useUserProfile";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import Skeleton from "@/components/ui/Skeleton";
import InfoSection from "@/components/layout/topbar/components/TaskBar/components/components/InfoSection/InfoSection";
import MenuRender from "@/components/layout/topbar/components/TaskBar/components/components/MenuRender/MenuRender";

export default function TaskModal({ onClose }: TaskModalProps) {
  const { userData } = useUserProfile();
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  const [userInitial, setUserInitial] = useState("?");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const userName = (userData?.signUpFullName || userData?.signUpEmail || "Member").trim();
      const nameParts = userName.split(/\s+/).filter(Boolean);
      const firstLetter = nameParts[0]?.charAt(0).toUpperCase() || "?";
      const lastLetter = nameParts[1]?.charAt(0).toUpperCase() || "";

      setUserInitial(firstLetter + lastLetter);
      setFullName(userName);
      setLoading(false);
    }
  }, [userData]);

  return (
    <>
      <div className="w-full h-1 bg-cu-accent" />
      <button
        type="button"
        aria-label="Close profile drawer"
        onClick={onClose}
        className="absolute w-9 h-9 rounded-full top-[14px] -left-[46px] bg-cu-elevated border border-cu-border font-semibold text-cu-text-muted hover:text-cu-text hover:rotate-180 transition-transform duration-300 ease-in-out"
      >
        ✕
      </button>
      <div className="flex-row w-full px-8 pt-6">
        <div className="flex w-full gap-2 mb-8">
          <div className="relative">
            <div className="flex justify-center items-center min-w-16 h-16 bg-emerald-500 rounded-full text-white text-[24px] font-sans cursor-default">
              {loading ? "?" : userInitial}
            </div>
            <span className="absolute bottom-0 right-0 w-4 h-4 border-2 border-cu-elevated bg-emerald-500 rounded-full" />
          </div>

          <div className="flex-row w-full ">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center text-lg font-sans font-medium text-cu-text mr-1">
                {loading ? <Skeleton /> : fullName}
              </div>
              <div className="flex items-center gap-2">
                {workspaceId ? (
                  <Link
                    href={`/${workspaceId}/my-tasks`}
                    onClick={onClose}
                    className="rounded-md bg-cu-accent-soft px-2.5 py-1 text-xs font-semibold text-cu-accent-text hover:bg-cu-accent/20 transition-colors"
                  >
                    Open My Tasks
                  </Link>
                ) : null}
                <div className="flex items-center bg-emerald-500/15 rounded text-emerald-600 dark:text-emerald-400 px-2 py-[5px] text-xs font-sans">
                  Online
                </div>
              </div>
            </div>
            <InfoSection />
          </div>
        </div>
        <ButtonAiResults />
      </div>
      <MenuRender />
    </>
  );
}
