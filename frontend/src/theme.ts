// Design tokens (from /app/design_guidelines.json). Light + Dark.
import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#F4F5FF",
  onSurface: "#1E1B4B",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#312E81",
  surfaceTertiary: "#E0E7FF",
  onSurfaceTertiary: "#3730A3",
  surfaceInverse: "#1E1B4B",
  onSurfaceInverse: "#FFFFFF",
  muted: "#64748B",
  brand: "#312E81",
  onBrand: "#FFFFFF",
  brandPrimary: "#4338CA",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#F59E0B",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#818CF8",
  onBrandTertiary: "#FFFFFF",
  success: "#10B981",
  onSuccess: "#FFFFFF",
  successSoft: "#D1FAE5",
  warning: "#F59E0B",
  onWarning: "#FFFFFF",
  error: "#F43F5E",
  onError: "#FFFFFF",
  errorSoft: "#FFE4E6",
  info: "#3B82F6",
  onInfo: "#FFFFFF",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  divider: "#F1F5F9",
  gold: "#F59E0B",
  goldDeep: "#B45309",
  shadow: "#1E1B4B",
  category_pentateuco: "#3B82F6",
  category_historia: "#F97316",
  category_poeticos: "#A855F7",
  category_profetas: "#EF4444",
  category_evangelhos: "#22C55E",
  category_cartas: "#EAB308",
  category_coroa: "#312E81",
};

const dark: typeof light = {
  ...light,
  surface: "#0E0C2A",
  onSurface: "#EEF2FF",
  surfaceSecondary: "#1B1847",
  onSurfaceSecondary: "#E0E7FF",
  surfaceTertiary: "#2A2666",
  onSurfaceTertiary: "#C7D2FE",
  surfaceInverse: "#EEF2FF",
  onSurfaceInverse: "#1E1B4B",
  muted: "#A5B4FC",
  brand: "#4F46E5",
  brandPrimary: "#6366F1",
  brandTertiary: "#4338CA",
  successSoft: "#064E3B",
  errorSoft: "#4C0519",
  border: "#2E2A6B",
  borderStrong: "#4338CA",
  divider: "#221E55",
  shadow: "#000000",
  category_coroa: "#F59E0B",
};

export type ThemeColors = typeof light;
export const defaultScheme = "light" satisfies ColorScheme;
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light, dark };

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function makeStyles<T extends NamedStyles<T>>(
  factory: (colors: ThemeColors) => T & NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)) as T, [colors]);
  };
}

export const F = { r: "Nunito", b: "NunitoBold", x: "NunitoExtraBold", k: "NunitoBlack" };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const R = { sm: 8, md: 16, lg: 24, pill: 999 };
