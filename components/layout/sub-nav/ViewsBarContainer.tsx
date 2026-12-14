"use client";
import React from "react";
import SubBarNavTop from "@/components/layout/sub-nav/SubBarNavTop";

interface ViewsBarContainerProps {
  spaceName?: string;
  activeView?: string;
  onSelectView?: (view: string) => void;
}

const ViewsBarContainer = ({
  activeView = "list",
  onSelectView,
}: ViewsBarContainerProps) => {
  return (
    <div className="min-w-0">
      <SubBarNavTop
        activeView={activeView}
        onSelectView={onSelectView}
      />
    </div>
  );
};

export default ViewsBarContainer;
