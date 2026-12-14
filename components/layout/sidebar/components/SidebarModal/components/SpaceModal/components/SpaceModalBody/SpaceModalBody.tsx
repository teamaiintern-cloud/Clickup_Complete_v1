import React from "react";

import { useWorkspaceFormContext } from "@/components/providers/FormProviders/WorkspaceFormProvider";
import { Space } from "@/types/domain";
import { AddIcons } from "@/components/layout/sidebar/components/SidebarModal/components/AddIcons";
import IconAndNamePicker from "@/components/layout/sidebar/components/SidebarModal/components/SpaceModal/components/SpaceModalBody/components/IconAndNamePicker";
import DescriptionInput from "@/components/layout/sidebar/components/SidebarModal/components/SpaceModal/components/SpaceModalBody/components/DescriptionInput";
import PrivacyToggle from "@/components/layout/sidebar/components/SidebarModal/components/SpaceModal/components/SpaceModalBody/components/PrivacyToggle";

interface SpaceModalBodyProps {
  isModalVisible: boolean;
  setModalVisible: (visible: boolean) => void;
  selectedColor: string;
  setSelectedColor: (color: string) => void;
  selectedIcon: keyof typeof AddIcons;
  setSelectedIcon: (icon: keyof typeof AddIcons) => void;
}

const SpaceModalBody: React.FC<SpaceModalBodyProps> = ({
  isModalVisible,
  setModalVisible,
  selectedColor,
  setSelectedColor,
  selectedIcon,
  setSelectedIcon,
}) => {
  const { setFormData } = useWorkspaceFormContext();
  return (
    <div className="p-6">
      <IconAndNamePicker
        isModalVisible={isModalVisible}
        setModalVisible={setModalVisible}
        selectedColor={selectedColor}
        selectedIcon={selectedIcon}
        setSelectedColor={(color: string) => {
          setSelectedColor(color);
        }}
        setSelectedIcon={(icon: keyof typeof AddIcons) => {
          setSelectedIcon(icon);
          setFormData((prevState: Space) => ({
            ...prevState,
            icon:
              typeof prevState.icon === "string"
                ? [{ selectedIconName: icon }]
                : [{ ...prevState.icon, selectedIconName: icon }],
          }));
        }}
      />
      <DescriptionInput />
      <PrivacyToggle />
    </div>
  );
};

export default SpaceModalBody;
