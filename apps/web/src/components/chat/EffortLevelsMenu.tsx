import { T } from "gt-react";

import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
} from "../../hooks/useSettings";
import { useEnvironmentProviders } from "../../state/environments";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from "../ui/menu";
import { collectEffortLevels } from "./effortLevels";

/** Every effort level the connected providers offer, weakest first. */
export function useEffortLevels() {
  const providersByEnvironment = useEnvironmentProviders();
  return collectEffortLevels(
    [...providersByEnvironment.values()].flatMap((providers) =>
      (providers ?? []).flatMap((provider) => provider.models),
    ),
  );
}

/** Fork: menu body that shows and hides effort levels. The slider's right-click and Settings share it. */
export function EffortLevelsMenuItems() {
  const levels = useEffortLevels();
  const hidden = useClientSettings((settings) => settings.hiddenEffortLevels);
  // A slider needs two ends, so the last two shown levels cannot be turned off.
  const atMinimum = levels.filter((level) => !hidden.includes(level.id)).length <= 2;
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Show in effort slider</T>
        </MenuGroupLabel>
        {levels.map((level) => {
          const shown = !hidden.includes(level.id);
          return (
            <MenuCheckboxItem
              key={level.id}
              checked={shown}
              disabled={shown && atMinimum}
              onCheckedChange={(checked) => {
                const others = getClientSettings().hiddenEffortLevels.filter(
                  (id) => id !== level.id,
                );
                updateClientSettings({
                  hiddenEffortLevels: checked ? others : [...others, level.id],
                });
              }}
            >
              <span className="inline-block first-letter:uppercase">{level.label}</span>
            </MenuCheckboxItem>
          );
        })}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem
        disabled={hidden.length === 0}
        onClick={() => updateClientSettings({ hiddenEffortLevels: [] })}
      >
        <T>Show all levels</T>
      </MenuItem>
    </>
  );
}
