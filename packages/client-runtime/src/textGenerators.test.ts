import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { nextTextGeneratorId, planTextGenerator } from "./textGenerators.ts";

describe("nextTextGeneratorId", () => {
  it("skips ids that would make a selection name another target", () => {
    const settings = {
      providerInstances: {
        [ProviderInstanceId.make("openai")]: { driver: ProviderDriverKind.make("codex") },
      },
      textGenerators: {
        [ProviderInstanceId.make("openai-2")]: {
          kind: "openaiCompatible" as const,
          baseUrl: "https://api.openai.com/v1",
          apiKey: "",
          enabled: true,
        },
      },
    };
    const providers = [{ instanceId: ProviderInstanceId.make("openai-3") }];

    expect(nextTextGeneratorId("openai", settings, providers)).toBe("openai-4");
    // A driver's default instance id is taken even before it has a snapshot or config.
    expect(nextTextGeneratorId("cursor", settings, [])).toBe("cursor-2");
    expect(nextTextGeneratorId("openrouter", settings, providers)).toBe("openrouter");
  });
});

describe("planTextGenerator", () => {
  const saved = {
    kind: "openaiCompatible" as const,
    baseUrl: "https://api.example.com/v1",
    apiKey: "saved",
    enabled: true,
  };
  const plan = (form: Partial<Parameters<typeof planTextGenerator>[1]>) =>
    Option.getOrUndefined(planTextGenerator(saved, { ...saved, label: "", apiKey: "", ...form }));

  it("keeps the saved key only while the endpoint and API type are unchanged", () => {
    expect(plan({ baseUrl: " https://api.example.com/v1 " })?.apiKey).toBe("saved");
    expect(plan({ baseUrl: "https://other.example.com/v1" })?.apiKey).toBe("");
    expect(plan({ kind: "anthropic" })?.apiKey).toBe("");
    expect(plan({ apiKey: " typed " })?.apiKey).toBe("typed");
  });

  it("refuses an address that is not HTTP or HTTPS", () => {
    expect(plan({ baseUrl: "ftp://api.example.com" })).toBeUndefined();
    expect(plan({ baseUrl: "" })).toBeUndefined();
  });
});
