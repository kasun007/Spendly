import { useColorScheme } from "react-native";

/** Same tokens as the desktop (docs/design-spec.md §2), so both apps feel like one product. */
const light = {
  background: "#FFFFFF",
  surface: "#F7F7F8",
  card: "#FFFFFF",
  muted: "#F2F2F4",
  border: "#E6E6E9",
  text: "#17171B",
  textMuted: "#5E5E68",
  primary: "#17171B",
  primaryText: "#FFFFFF",
  brand: "#3A5CCC",
  brandText: "#FFFFFF",
  brandSoft: "#EDF1FD",
  warning: "#A1520A",
  warningSoft: "#FDF3E7",
  success: "#1D7344",
  successSoft: "#E8F4EC",
  destructive: "#B4232C",
  // Accents for icons, tiles and tints. Fills from the validated dataviz palette; the soft
  // variants are backgrounds only, so text on them stays in `text`/`textMuted`.
  blue: "#2A78D6",
  blueSoft: "#E9F1FC",
  orange: "#EB6834",
  orangeSoft: "#FDEEE7",
  green: "#1BAF7A",
  greenSoft: "#E6F6F0",
  amber: "#EDA100",
  amberSoft: "#FDF5E1",
  pink: "#E87BA4",
  pinkSoft: "#FCEEF3",
  violet: "#6250D6",
  violetSoft: "#EEECFB",
};

const dark: typeof light = {
  background: "#0F0F11",
  surface: "#141417",
  card: "#17171A",
  muted: "#1E1E22",
  border: "#27272C",
  text: "#ECECEF",
  textMuted: "#A3A3AD",
  primary: "#ECECEF",
  primaryText: "#0F0F11",
  brand: "#8AA4FF",
  brandText: "#0F0F11",
  brandSoft: "#1D2338",
  warning: "#F0A458",
  warningSoft: "#2A2015",
  success: "#5BD08F",
  successSoft: "#15261C",
  destructive: "#FF8A8F",
  blue: "#3987E5",
  blueSoft: "#16243A",
  orange: "#D95926",
  orangeSoft: "#2D1B13",
  green: "#199E70",
  greenSoft: "#122A21",
  amber: "#C98500",
  amberSoft: "#2B2210",
  pink: "#D55181",
  pinkSoft: "#2D1620",
  violet: "#9085E9",
  violetSoft: "#1F1C36",
};

export type Accent = "blue" | "orange" | "green" | "amber" | "pink" | "violet";
export const accentSoft = (c: Colors, a: Accent) => c[`${a}Soft` as const];

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const isDarkScheme = (c: Colors) => c.background === dark.background;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };
export const radius = { sm: 6, md: 10, lg: 14 };
export const font = { micro: 11, small: 12, body: 15, title: 20, hero: 28 };
