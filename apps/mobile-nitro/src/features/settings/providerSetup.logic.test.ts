import { ProviderDriverKind, type ProviderInstanceConfig } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";

import {
  ACP_REGISTRY,
  managedRegistryAgentId,
  planNewProvider,
  planProviderConfigSave,
  planTextGenerator,
  textGeneratorPatch,
  upsertCustomModel,
} from "./providerSetup.logic.ts";

const codex = ProviderDriverKind.make("codex");
const antigravity = ProviderDriverKind.make("antigravity");

describe("planNewProvider", () => {
  it("keeps a built-in driver's own id for its default label and avoids taken ids", () => {
    expect(planNewProvider({ driver: codex, label: "Codex", existingIds: new Set() })).toEqual({
      instanceId: "codex",
      instance: {
        driver: "codex",
        displayName: "Codex",
        enabled: true,
        config: { setupMode: "existing" },
      },
    });
    expect(
      planNewProvider({ driver: codex, label: "Codex", existingIds: new Set(["codex"]) })
        .instanceId,
    ).not.toBe("codex");
  });

  it("records the registry agent so removal can uninstall its managed binary", () => {
    const { instance } = planNewProvider({
      driver: ACP_REGISTRY,
      label: "Goose",
      agent: { id: "goose", icon: null },
      existingIds: new Set(),
    });
    expect(instance.config).toEqual({ agentId: "goose" });
    expect(managedRegistryAgentId(instance)).toBe("goose");
    expect(
      managedRegistryAgentId({ ...instance, config: { agentId: "goose", source: "local" } }),
    ).toBeUndefined();
  });
});

describe("planProviderConfigSave", () => {
  const instance: ProviderInstanceConfig = {
    driver: antigravity,
    displayName: "Work",
    config: { apiKey: "saved", binaryPath: "/opt/agy", gcpProject: "old" },
  };

  it("keeps blank secrets and locked fields, clears blank omit fields, persists blank persist fields", () => {
    expect(
      planProviderConfigSave({
        instance,
        draft: { apiKey: " ", gcpProject: "", binaryPath: "", gcpLocation: " eu-west1 " },
        name: " Personal ",
        locked: [],
      }),
    ).toEqual({
      instance: {
        driver: "antigravity",
        displayName: "Personal",
        config: { apiKey: "saved", binaryPath: "", gcpLocation: "eu-west1" },
      },
    });
    expect(
      planProviderConfigSave({
        instance,
        draft: { gcpProject: "new" },
        name: null,
        locked: ["config.gcpProject"],
      }),
    ).toEqual({ instance });
  });

  it("names the first field the schema rejects instead of saving", () => {
    expect(
      planProviderConfigSave({
        instance,
        draft: { authMethod: "not-a-method" },
        name: null,
        locked: undefined,
      }),
    ).toEqual({ invalidField: "Sign-in method" });
  });
});

describe("upsertCustomModel", () => {
  it("adds with the id as the fallback name and renames in place", () => {
    const added = upsertCustomModel([], { editing: null, slug: " gpt-x ", name: " " });
    expect(added).toEqual([{ slug: "gpt-x", name: "gpt-x", capabilities: null }]);
    expect(upsertCustomModel(added, { editing: "gpt-x", slug: "gpt-x", name: "GPT X" })).toEqual([
      { slug: "gpt-x", name: "GPT X", capabilities: null },
    ]);
  });
});

describe("text generators", () => {
  const saved = {
    kind: "openaiCompatible" as const,
    baseUrl: "https://api.example.com/v1",
    apiKey: "secret",
    enabled: true,
  };

  it("keeps the saved key only while the endpoint and API type are unchanged", () => {
    const plan = (baseUrl: string, kind: "openaiCompatible" | "anthropic") =>
      Option.getOrUndefined(
        planTextGenerator({ saved, kind, label: "", baseUrl, apiKey: "", enabled: true }),
      )?.apiKey;
    expect(plan(" https://api.example.com/v1 ", "openaiCompatible")).toBe("secret");
    expect(plan("https://other.example.com/v1", "openaiCompatible")).toBe("");
    expect(plan("https://api.example.com/v1", "anthropic")).toBe("");
  });

  it("sends edits as updates only to servers that accept them", () => {
    expect(textGeneratorPatch(saved, { editing: true, acceptsUpdates: true })).toEqual({
      update: saved,
    });
    expect(textGeneratorPatch(saved, { editing: true, acceptsUpdates: false })).toBe(saved);
    expect(textGeneratorPatch(saved, { editing: false, acceptsUpdates: true })).toBe(saved);
  });
});
