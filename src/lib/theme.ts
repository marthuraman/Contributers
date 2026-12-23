export const THEME_COOKIE = "theme";
export type Theme = "light" | "dark";

/** Undefined means "follow the device". */
export function parseTheme(value: string | undefined): Theme | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}
