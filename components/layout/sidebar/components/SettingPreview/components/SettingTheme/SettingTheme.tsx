"use client";

import ThemeColor from "@/components/layout/sidebar/components/SettingPreview/components/SettingTheme/components/ThemeColor";
import Appearance from "@/components/layout/sidebar/components/SettingPreview/components/SettingTheme/components/Appearance";
import Contrast from "@/components/layout/sidebar/components/SettingPreview/components/SettingTheme/components/Contrast";
import { AccentName, useTheme } from "@/components/providers/ThemeProvider/ThemeProvider";

export default function SettingTheme() {
  const { mode, setMode, accent, setAccent, highContrast, setHighContrast } =
    useTheme();

  return (
    <>
      <ThemeColor
        activeColor={accent}
        handleColorChange={(color) => setAccent(color as AccentName)}
      />
      <Appearance
        selectedMode={mode}
        setSelectedMode={(next) => setMode(next as "light" | "dark")}
      />
      <Contrast
        highContrast={highContrast}
        setHighContrast={setHighContrast}
      />
    </>
  );
}
