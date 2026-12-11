import { useColorScheme } from "react-native";

/**
 * Spendly design tokens (Material 3 inspired). Deep navy text and surfaces, a vibrant purple
 * brand, and teal / emerald / coral accents. Text colours meet WCAG AA on their backgrounds;
 * accent fills are for icons, bars and tints, with text kept in `text` / `textMuted`.
 */
const light = {
  background: "#FFFFFF",
  surface: "#F4F5FB",
  card: "#FFFFFF",
  muted: "#ECEEF6",
  border: "#E1E4EF",
  text: "#0F1B3D",
  textMuted: "#5B6480",
  primary: "#0F1B3D",
  primaryText: "#FFFFFF",
  brand: "#6C4CF1",
  brandText: "#FFFFFF",
  brandSoft: "#EFEBFE",
  warning: "#B45309",
  warningSoft: "#FEF3E2",
  success: "#0B8A5E",
  successSoft: "#E3F7EE",
  destructive: "#D0393F",
  destructiveSoft: "#FDECEC",
  navy: "#0F1B3D",
  // Accents for icons, tiles, bars and tints. The soft variants are backgrounds only.
  blue: "#2A78D6",
  blueSoft: "#E9F1FC",
  orange: "#EB6834",
  orangeSoft: "#FDEEE7",
  green: "#12A574",
  greenSoft: "#E3F7EE",
  amber: "#E39B00",
  amberSoft: "#FDF5E1",
  pink: "#E2649A",
  pinkSoft: "#FCEEF3",
  violet: "#6C4CF1",
  violetSoft: "#EFEBFE",
  teal: "#0EA5A4",
  tealSoft: "#E0F5F5",
  coral: "#F2675C",
  coralSoft: "#FDECEA",
  /** Shadow colour for raised cards. */
  shadow: "#1B2559",
};

const dark: typeof light = {
  background: "#0A0F1F",
  surface: "#0B1124",
  card: "#141B33",
  muted: "#1B2340",
  border: "#252F52",
  text: "#EEF1FA",
  textMuted: "#A3ABC6",
  primary: "#EEF1FA",
  primaryText: "#0A0F1F",
  brand: "#9D8BFF",
  brandText: "#0A0F1F",
  brandSoft: "#231E4A",
  warning: "#FBBF24",
  warningSoft: "#2A2112",
  success: "#34D399",
  successSoft: "#0F2A22",
  destructive: "#FF7A7F",
  destructiveSoft: "#33171B",
  navy: "#0A0F1F",
  blue: "#4C94EC",
  blueSoft: "#15233D",
  orange: "#F07B4B",
  orangeSoft: "#2E1B13",
  green: "#2BC08C",
  greenSoft: "#0F2A22",
  amber: "#F2B21E",
  amberSoft: "#2B2210",
  pink: "#EC7BAB",
  pinkSoft: "#2D1622",
  violet: "#9D8BFF",
  violetSoft: "#231E4A",
  teal: "#2DC5C3",
  tealSoft: "#0E2A2D",
  coral: "#FF867C",
  coralSoft: "#33191A",
  shadow: "#000000",
};

export type Accent = "blue" | "orange" | "green" | "amber" | "pink" | "violet" | "teal" | "coral";
export const accentSoft = (c: Colors, a: Accent) => c[`${a}Soft` as const];

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const isDarkScheme = (c: Colors) => c.background === dark.background;

/** Gradients, applied selectively: the hero card, primary buttons and highlights. */
export function gradients(c: Colors) {
  const d = isDarkScheme(c);
  return {
    hero: d ? ["#2A1F6E", "#5B3FD6", "#0E8F8E"] : ["#1E1B4B", "#5B3FD6", "#8B5CF6"],
    brand: d ? ["#7C64FF", "#A78BFA"] : ["#6C4CF1", "#8B5CF6"],
    income: d ? ["#0F766E", "#2BC08C"] : ["#0EA5A4", "#12A574"],
    expense: d ? ["#B23A48", "#F2675C"] : ["#F2675C", "#E2649A"],
    sunrise: d ? ["#B45309", "#E39B00"] : ["#F59E0B", "#F2675C"],
  } satisfies Record<string, string[]>;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };
export const radius = { sm: 8, md: 12, lg: 18, xl: 24 };
export const font = { micro: 11, small: 12, body: 15, title: 20, hero: 28 };

/** Soft elevation for raised cards (iOS shadow + Android elevation). */
export function elevation(c: Colors, level: 1 | 2 | 3 = 1) {
  return {
    shadowColor: c.shadow,
    shadowOpacity: isDarkScheme(c) ? 0.35 : [0.05, 0.08, 0.14][level - 1],
    shadowRadius: [8, 14, 22][level - 1],
    shadowOffset: { width: 0, height: [2, 5, 10][level - 1] },
    elevation: [1, 3, 6][level - 1],
  };
}
