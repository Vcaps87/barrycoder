export type ThemeName =
  | "Barry Yellow"
  | "Mint"
  | "Sage"
  | "Sky"
  | "Powder Blue"
  | "Lilac"
  | "Lavender"
  | "Peach"
  | "Apricot"
  | "Rose"
  | "Blush"
  | "Sand"
  | "Buttercream"
  | "Pistachio"
  | "Seafoam"
  | "Aqua"
  | "Periwinkle"
  | "Mauve"
  | "Pink Lemonade"
  | "Coral"
  | "Melon"
  | "Vanilla"
  | "Pear"
  | "Cloud"
  | "Golden Hour"
  | "Lemon Drop"
  | "Fresh Mint"
  | "Garden Green"
  | "Pool Blue"
  | "Cornflower"
  | "Orchid"
  | "Grape Soda"
  | "Raspberry"
  | "Strawberry"
  | "Tangerine"
  | "Clay";

export type PastelTheme = {
  name: ThemeName;
  base: string;
  soft: string;
  surface: string;
};

export const themes: PastelTheme[] = [
  { name: "Barry Yellow", base: "#fff18a", soft: "#fff7bd", surface: "#fffbe2" },
  { name: "Mint", base: "#cfeedd", soft: "#e7f7ee", surface: "#f4fcf7" },
  { name: "Sage", base: "#dbe6c5", soft: "#edf3dd", surface: "#f8fbef" },
  { name: "Sky", base: "#cfe8f5", soft: "#e7f4fa", surface: "#f5fbfe" },
  { name: "Powder Blue", base: "#d9e4f7", soft: "#ecf2fb", surface: "#f7faff" },
  { name: "Lilac", base: "#e3d5f5", soft: "#f0e9fb", surface: "#fbf8ff" },
  { name: "Lavender", base: "#ddd7f7", soft: "#eeebfc", surface: "#faf9ff" },
  { name: "Peach", base: "#f8d9c5", soft: "#fdece1", surface: "#fff8f3" },
  { name: "Apricot", base: "#f7dfb5", soft: "#fff0cf", surface: "#fff9ed" },
  { name: "Rose", base: "#f3d1dc", soft: "#fae7ee", surface: "#fff7fa" },
  { name: "Blush", base: "#f6dde1", soft: "#fbecf0", surface: "#fff8fa" },
  { name: "Sand", base: "#e9dfc8", soft: "#f4eddd", surface: "#fbf8ef" },
  { name: "Buttercream", base: "#fff0b8", soft: "#fff7d8", surface: "#fffdf0" },
  { name: "Pistachio", base: "#d7efbd", soft: "#edf8dd", surface: "#fbfff4" },
  { name: "Seafoam", base: "#c9efe6", soft: "#e5f8f4", surface: "#f5fffc" },
  { name: "Aqua", base: "#c7edf0", soft: "#e4f8fa", surface: "#f4fdff" },
  { name: "Periwinkle", base: "#d4dcfa", soft: "#e9eefc", surface: "#f8faff" },
  { name: "Mauve", base: "#ead4e8", soft: "#f5e9f4", surface: "#fff8fe" },
  { name: "Pink Lemonade", base: "#ffd7e6", soft: "#ffeaf2", surface: "#fff8fb" },
  { name: "Coral", base: "#ffd3c9", soft: "#ffe9e3", surface: "#fff7f4" },
  { name: "Melon", base: "#ffdcb8", soft: "#ffefd9", surface: "#fff9f0" },
  { name: "Vanilla", base: "#f6edc8", soft: "#fbf6df", surface: "#fffdf2" },
  { name: "Pear", base: "#e5efbc", soft: "#f3f8dc", surface: "#fcfff1" },
  { name: "Cloud", base: "#dcecf3", soft: "#edf7fb", surface: "#f8fdff" },
  { name: "Golden Hour", base: "#ffd66b", soft: "#ffe9a8", surface: "#fff6d9" },
  { name: "Lemon Drop", base: "#f7e85f", soft: "#fbf3a8", surface: "#fffbdc" },
  { name: "Fresh Mint", base: "#9fe8c2", soft: "#d6f6e5", surface: "#f1fff7" },
  { name: "Garden Green", base: "#b7dc7e", soft: "#e1f2bf", surface: "#f7ffe8" },
  { name: "Pool Blue", base: "#91ddeb", soft: "#d2f4f9", surface: "#f0fdff" },
  { name: "Cornflower", base: "#a9c4ff", soft: "#dde8ff", surface: "#f4f8ff" },
  { name: "Orchid", base: "#d7a8f1", soft: "#efd8fb", surface: "#fbf2ff" },
  { name: "Grape Soda", base: "#c2b0ff", soft: "#e5dcff", surface: "#f8f5ff" },
  { name: "Raspberry", base: "#f5a4c3", soft: "#fbd7e5", surface: "#fff2f7" },
  { name: "Strawberry", base: "#ffaaa6", soft: "#ffd9d6", surface: "#fff3f1" },
  { name: "Tangerine", base: "#ffbd7a", soft: "#ffe1bd", surface: "#fff5e8" },
  { name: "Clay", base: "#e5b08e", soft: "#f4d8c4", surface: "#fff3ec" },
];

export const themeStorageKey = "barry-coder-theme";
export const themePreferenceStorageKey = "barry-coder-theme-preference-saved";

export function applyTheme(theme: PastelTheme) {
  document.documentElement.style.setProperty("--pastel-bg", theme.base);
  document.documentElement.style.setProperty("--pastel-bg-soft", theme.soft);
  document.documentElement.style.setProperty("--pastel-surface", theme.surface);
}

export function randomTheme() {
  return themes[Math.floor(Math.random() * themes.length)] ?? themes[0];
}

export function hasSavedThemePreference() {
  const saved = localStorage.getItem(themeStorageKey);
  return localStorage.getItem(themePreferenceStorageKey) === "true" || Boolean(saved && saved !== "Barry Yellow");
}

export function getSavedTheme() {
  if (!hasSavedThemePreference()) {
    return randomTheme();
  }

  const saved = localStorage.getItem(themeStorageKey);
  return themes.find((theme) => theme.name === saved) ?? randomTheme();
}
