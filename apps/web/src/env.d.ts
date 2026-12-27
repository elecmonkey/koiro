interface ImportMetaEnv {
  /** 站点名称（构建时注入），默认 Koiro */
  readonly PUBLIC_SITE_NAME?: string;
}

/** 仅在 `KOIRO_ANDROID_BUILD=1` 时为 true；线上 Web 构建中为字面量 false 并触发死代码消除 */
declare const __ANDROID_SHELL__: boolean;
