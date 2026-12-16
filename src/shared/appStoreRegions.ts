// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

// App Store Connect storefronts in the two-letter format used by iTunes Lookup.
// https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/
export const appStoreRegions = `
af al dz ao ai ag ar am au at az bs bh bb by be bz bj bm bt bo ba bw br vg bn bg bf
kh cm ca cv ky td cl cn co cd cg cr ci hr cy cz dk dm do ec eg sv ee sz fj fi fr ga
gm ge de gh gr gd gt gw gy hn hk hu is in id iq ie il it jm jp jo kz ke xk kw kg la
lv lb lr ly lt lu mo mg mw my mv ml mt mr mu mx fm md mn me ms ma mz mm na nr np nl
nz ni ne ng mk no om pk pw pa pg py pe ph pl pt qa kr ro ru rw st sa sn rs sc sl sg
sk si sb za es lk kn lc vc sr se ch tw tj tz th to tt tn tr tm tc ug ua ae gb us uy
uz vu ve vn ye zm zw
`
  .trim()
  .split(/\s+/);

export const defaultAppStoreRegion = "us";

export function isAppStoreRegion(value: unknown): value is string {
  return typeof value === "string" && appStoreRegions.includes(value);
}
