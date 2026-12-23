import { afterEach, expect, it, vi } from "vite-plus/test";

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => env,
}));

afterEach(() => {
  for (const key of Object.keys(env)) delete env[key];
  vi.unstubAllEnvs();
});

async function loadConfig(values: Record<string, string>) {
  vi.resetModules();
  Object.assign(env, values);
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  return (await import("./app.config.ts")).default;
}

const projectId = "11111111-2222-4333-8444-555555555555";

it.each(["development", "preview", "production"])(
  "selects the Android launcher artwork for %s",
  async (variant) => {
    const config = await loadConfig({ APP_VARIANT: variant });
    const production = variant === "production";
    expect(config.android?.adaptiveIcon).toMatchObject({
      foregroundImage: production
        ? "./assets/android-icon-production.png"
        : "./assets/android-icon-foreground.png",
      monochromeImage: production
        ? "./assets/android-icon-production.png"
        : "./assets/android-icon-mark.png",
    });
  },
);

it.each([
  ["development", " Dev", "-dev", ".dev", "appVersion"],
  ["preview", " Preview", "-preview", ".preview", "fingerprint"],
  ["production", "", "", "", "fingerprint"],
])("isolates %s builds and updates", async (variant, label, scheme, suffix, policy) => {
  const id = "tech.ronsoni.r3code" + suffix;
  const config = await loadConfig({
    APP_VARIANT: variant,
    R3CODE_EAS_PROJECT_ID: projectId,
    MOBILE_VERSION_POLICY: "appVersion",
  });
  expect(config).toMatchObject({
    name: "R3 Code" + label,
    owner: "rudironsoni",
    slug: "r3code",
    scheme: "r3code" + scheme,
    ios: {
      bundleIdentifier: id,
      entitlements: { "keychain-access-groups": [`$(AppIdentifierPrefix)${id}`] },
    },
    android: { package: id, intentFilters: [] },
    runtimeVersion: { policy },
    extra: { eas: { projectId } },
    updates: {
      enabled: true,
      url: `https://u.expo.dev/${projectId}`,
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
    },
  });
  expect(config.ios?.appleTeamId).toBeUndefined();
  expect(config.ios?.associatedDomains).toBeUndefined();
  expect(config.plugins).toContainEqual([
    "expo-widgets",
    expect.objectContaining({ bundleIdentifier: id + ".widgets", groupIdentifier: "group." + id }),
  ]);
  expect(config.plugins).toContainEqual([
    "expo-sharing",
    expect.objectContaining({
      ios: expect.objectContaining({
        enabled: true,
        extensionBundleIdentifier: id + ".sharing",
        appGroupId: "group." + id,
      }),
    }),
  ]);
});

it("keeps local work unlinked and Personal Team capabilities explicit", async () => {
  const id = "com.example.r3code.dev";
  const config = await loadConfig({
    T3CODE_IOS_PERSONAL_TEAM: "1",
    T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID: id,
    R3CODE_APPLE_TEAM_ID: "1234567890",
  });
  expect(config.ios?.bundleIdentifier).toBe(id);
  expect(config.ios?.appleTeamId).toBeUndefined();
  expect(config.ios?.entitlements?.["keychain-access-groups"]).toEqual([
    `$(AppIdentifierPrefix)${id}`,
  ]);
  expect(config.updates?.enabled).toBe(false);
  expect(config.updates?.url).toBeUndefined();
  expect(config.extra?.eas.projectId).toBe("00000000-0000-0000-0000-000000000000");
  expect(config.plugins?.some((p) => Array.isArray(p) && p[0] === "expo-widgets")).toBe(false);
  expect(config.plugins).toContainEqual([
    "expo-sharing",
    expect.objectContaining({ ios: expect.objectContaining({ enabled: false }) }),
  ]);
});

it("rejects unknown variants", async () => {
  await expect(loadConfig({ APP_VARIANT: "prod" })).rejects.toThrow("APP_VARIANT");
});
it.each(["", "bad", "D763FCB8-D37C-41EA-A773-B54A0AB4A454"])(
  "refuses EAS project %j",
  async (id) => {
    await expect(loadConfig({ EAS_BUILD: "true", R3CODE_EAS_PROJECT_ID: id })).rejects.toThrow(
      "R3CODE_EAS_PROJECT_ID",
    );
  },
);
