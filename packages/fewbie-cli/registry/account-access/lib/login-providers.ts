import type { ComponentType } from "react";

import { GoogleMark, LarkMark, NightWatchMark, type ProviderMarkProps } from "./provider-marks";

/** Languages the bundled brand names are written in. */
export type LoginProviderLocale = "en" | "zh";

interface LoginProviderBrand {
  mark: ComponentType<ProviderMarkProps>;
  /** Brand proper nouns; "飞书" is the Chinese name of Lark. */
  names: Record<LoginProviderLocale, string>;
}

/**
 * The sign-in provider catalog. Brands are assets, not host copy: the button
 * mark and the brand name live here so every host renders the same button, and
 * a host only decides which providers it supports and where each one starts its
 * handshake. Adding a provider is a registry change, not a host override.
 */
export const loginProviders = {
  nightwatch: { mark: NightWatchMark, names: { en: "NightWatch", zh: "NightWatch" } },
  lark: { mark: LarkMark, names: { en: "Lark", zh: "飞书" } },
  google: { mark: GoogleMark, names: { en: "Google", zh: "Google" } },
} satisfies Record<string, LoginProviderBrand>;

export type LoginProviderId = keyof typeof loginProviders;
