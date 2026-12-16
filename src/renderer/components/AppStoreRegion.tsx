// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { useState } from "react";
import { appStoreRegions } from "../../shared/appStoreRegions";
import { baseline } from "../ipc";

const names = new Intl.DisplayNames(undefined, { type: "region" });
const options = appStoreRegions
  .map((code) => ({
    code,
    name: names.of(code.toUpperCase()) ?? code.toUpperCase()
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function AppStoreRegion({ value, disabled }: { value: string; disabled: boolean }) {
  const [pending, setPending] = useState<string>();
  const [failed, setFailed] = useState(false);
  async function change(region: string) {
    setPending(region);
    setFailed(false);
    try {
      await baseline.updatePreferences({ appStoreRegion: region });
    } catch {
      setFailed(true);
    } finally {
      setPending(undefined);
    }
  }
  return (
    <div className="settings-row settings-row-action">
      <div className="settings-row-text">
        <span>
          <label htmlFor="app-store-region">App Store region</label>
        </span>
        <span className="settings-row-subtext" id="app-store-region-help">
          Sets the catalogue for update checks without changing your Apple Account.
        </span>
        {failed && <span role="alert">Couldn’t save the region. Choose it again to retry.</span>}
      </div>
      <select
        id="app-store-region"
        className="settings-region-input"
        aria-describedby="app-store-region-help"
        disabled={disabled || Boolean(pending)}
        value={pending ?? value}
        onChange={(event) => void change(event.currentTarget.value)}
      >
        {options.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
