import { Check, ChevronDown, Palette } from "lucide-react";
import type { PastelTheme } from "./themes";
import { themes } from "./themes";

type ThemePickerProps = {
  selectedTheme: PastelTheme;
  onThemeChange: (theme: PastelTheme) => void;
  compact?: boolean;
};

export function ThemePicker({ selectedTheme, onThemeChange }: ThemePickerProps) {
  return (
    <details className="theme-menu">
      <summary aria-label="Change colour theme">
        <span className="theme-current" style={{ background: selectedTheme.base }} />
        <Palette size={16} />
        <span>Colour</span>
        <ChevronDown size={15} />
      </summary>
      <div className="theme-popover">
        {themes.map((theme) => {
          const selected = selectedTheme.name === theme.name;
          return (
            <button
              className="theme-choice"
              key={theme.name}
              type="button"
              onClick={() => onThemeChange(theme)}
              aria-label={`Use ${theme.name} theme`}
              aria-pressed={selected}
            >
              <span className="theme-swatch" style={{ background: theme.base }}>
                {selected ? <Check size={13} /> : null}
              </span>
              <span>{theme.name}</span>
            </button>
          );
        })}
      </div>
    </details>
  );
}
