import type { OpenSettings } from "./open-settings.ts";
import type { Theme } from "./ready-made.ts";

export type ThemeChange =
  | { readonly act: "save"; readonly name: string }
  | { readonly act: "keep"; readonly theme: Theme }
  | { readonly act: "import"; readonly text: string; readonly from: string }
  | { readonly act: "rename"; readonly name: string; readonly wished: string }
  | { readonly act: "drop"; readonly name: string }
  | { readonly act: "wear"; readonly theme: Theme }
  | { readonly act: "give" };

const mine = "user";

export function changeThemes(settings: OpenSettings, change: ThemeChange): string | undefined {
  switch (change.act) {
    case "save":
      settings.saveTheme(mine, change.name);
      return change.name;
    case "keep":
      settings.keepTheme(mine, change.theme);
      return change.theme.name;
    case "import":
      return settings.importTheme(mine, change.text, change.from);
    case "rename":
      return settings.renameTheme(mine, change.name, change.wished);
    case "drop":
      return settings.dropTheme(mine, change.name);
    case "wear":
      settings.wearLook(mine, change.theme);
      return undefined;
    case "give":
      settings.giveLook();
      return undefined;
  }
}
