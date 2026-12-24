import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { providerCustomModels, settleCustomModel, withoutCustomModel } from "./customModels.ts";
import { providerClients } from "./providerClients.ts";

const describeDriver = (kind: string, config?: Record<string, unknown>) => {
  const driver = ProviderDriverKind.make(kind);
  return {
    definition: providerClients.get(driver),
    instance: { driver, ...(config === undefined ? {} : { config }) },
    provider: { models: [{ slug: "gpt-built-in", isCustom: false }] } as unknown as ServerProvider,
    row: {
      driver,
      instanceId: ProviderInstanceId.make(kind),
      explicitInstance: undefined,
      isDefault: true,
    },
  };
};

describe("custom models", () => {
  const codex = describeDriver("codex", { binaryPath: "/opt/codex", customModels: ["gpt-x"] });

  it("adds a model and keeps the rest of the config", () => {
    expect(settleCustomModel(codex, null, { slug: " gpt-y ", name: " Team " })).toEqual({
      next: {
        driver: "codex",
        config: {
          binaryPath: "/opt/codex",
          customModels: ["gpt-x", { slug: "gpt-y", name: "Team" }],
        },
      },
    });
  });

  it("renames in place and keeps the model's own capabilities", () => {
    const capabilities = {
      optionDescriptors: [{ id: "fastMode", label: "Fast", type: "boolean" as const }],
    };
    const tuned = describeDriver("codex", { customModels: [{ slug: "gpt-x", capabilities }] });
    expect(settleCustomModel(tuned, "gpt-x", { slug: "gpt-x", name: "X" })).toMatchObject({
      next: { config: { customModels: [{ slug: "gpt-x", name: "X", capabilities }] } },
    });
  });

  it("refuses a blank, built-in or repeated model", () => {
    for (const slug of [" ", "gpt-built-in", "gpt-x"]) {
      expect(settleCustomModel(codex, null, { slug, name: "" })).toHaveProperty("problem");
    }
  });

  it("removes one model", () => {
    expect(withoutCustomModel(codex, "gpt-x").config).toEqual({
      binaryPath: "/opt/codex",
      customModels: [],
    });
  });

  it("offers none for Antigravity, which only runs its account's catalog", () => {
    expect(providerCustomModels(describeDriver("antigravity"))).toBeNull();
    expect(providerCustomModels(describeDriver("codex"))).toEqual([]);
  });
});
