import { T, useGT, Var } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { EffortLevelsMenuItems, useEffortLevels } from "../chat/EffortLevelsMenu";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function EffortLevelsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const levels = useEffortLevels();
  const hidden = useClientSettings((settings) => settings.hiddenEffortLevels);
  const shown = levels.filter((level) => !hidden.includes(level.id)).length;
  return (
    <SettingsRow
      {...searchableSetting("effort-levels")}
      description={gt`Choose which levels the effort slider shows, for every model. A level in use always stays. You can also right-click the slider.`}
      resetAction={
        hidden.length === 0 ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset effort levels to default`}
            onClick={() => updateClientSettings({ hiddenEffortLevels: [] })}
          />
        )
      }
      control={
        <Menu>
          <MenuTrigger
            disabled={levels.length === 0}
            render={
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between sm:w-40"
                aria-label={gt`Effort levels: ${{ shown }} of ${{ total: levels.length }} on`}
              />
            }
          >
            <T>
              <Var>{shown}</Var> of <Var>{levels.length}</Var> on
            </T>
            <ChevronDownIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            <EffortLevelsMenuItems />
          </MenuPopup>
        </Menu>
      }
    />
  );
}
