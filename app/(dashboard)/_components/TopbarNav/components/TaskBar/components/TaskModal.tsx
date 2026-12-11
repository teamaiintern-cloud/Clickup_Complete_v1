"use client";
import React, { useState, useEffect } from "react";
import ButtonAiResults from "./components/ButtonAiResults";
import { TaskModalProps } from "../../type";
import { Icons } from "@/icons/icons";
import { useUserProfile } from "@/hooks/useUserProfile";
import Skeleton from "react-loading-skeleton";
import InfoSection from "./components/InfoSection/InfoSection";
import MenuRender from "./components/MenuRender/MenuRender";

export default function TaskModal({ onClose }: TaskModalProps) {
  const { userData } = useUserProfile();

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
              <div className="flex items-center bg-emerald-500/15 rounded text-emerald-600 dark:text-emerald-400 px-2 py-[5px] mt-1 ml-2 text-xs font-sans">
                Online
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
