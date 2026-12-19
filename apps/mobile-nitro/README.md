# T3 Code on Nitro UI

Ship mobile changes in [both clients](../../docs/internals/18_client-parity.md).
Nitro uses [client-runtime](../../packages/client-runtime/README.md) with native UIKit and Android hosts.

## Installing a cached build

From the repository root, install **before** starting the bundler. Choose one platform.
A [cache miss](../mobile/README.md#development) can start a CI or local build.

```sh
vp run mobile:install ios [simulator-udid] --app nitro
# or
vp run mobile:install android [device-id] --app nitro
```

Run `vp run start` in `apps/mobile-nitro`. Debug loads JS from this server. Reinstall when
the [native fingerprint](scripts/native-fingerprint.ts) changes, including bundled SVG edits.

## Running against a dev server on another machine

Relaunch the app with the **device-reachable** bundler URL (`-NitroUIDevServerURL <url>` on iOS,
`--es NitroUIDevServerURL <url>` on Android). Follow the [device launch and pairing steps](../../.agents/skills/test-t3-mobile/SKILL.md#nitro-appsmobile-nitro).
Paste the backend pairing URL into **Add environment → Address**.

## Building

- After changing a [native module](Modules/) spec, run `vp run prepare:native` in `apps/mobile-nitro`.
  It vendors Markdown sources and generates the preview stream before Nitro bindings.
  Avoid C++ keywords in specs. Invoke Swift callbacks with `callAndForget`.
- Local iOS builds need Xcode 27 on Apple silicon. Use [mobile:install](../../scripts/mobile-native-client.ts)
  for ad hoc simulator signing. `CODE_SIGNING_ALLOWED=NO` drops entitlements and breaks Keychain
  reads with `-34018`.
- Check the JS bundle with `vp run bundle:check` in `apps/mobile-nitro`.

## Runtime traps

- Import [platform globals](src/platform/globals.ts) first in [the entry point](src/index.tsx).
  The unwrapped dev bundle can overwrite `fetch` when `effect/http` loads.
- Call `invalidateLayout()` when a native view changes height outside React, such as after
  an image loads. Otherwise the list can keep the old cell size.
- Let the native keyboard layout guide move the composer and list together. JS keyboard
  events arrive late during interactive dismissal.
- For push notifications, enable the capability on the app ID and use a relay APNs key
  from the same team. The registered bundle ID is the topic.

- Personal Team or fork identity: the project derives every target's bundle id and display name
  from `T3NITRO_BUNDLE_ID` and `T3NITRO_DISPLAY_NAME`, and picks entitlements with
  `T3NITRO_ENTITLEMENTS_SUFFIX`. Their defaults keep the upstream identity. Override them as
  xcodebuild settings:

  ```sh
  xcodebuild -project ios/ReactNitro.xcodeproj -scheme ReactNitro -configuration Release \
    -destination generic/platform=iOS -allowProvisioningUpdates \
    DEVELOPMENT_TEAM=<team> T3NITRO_BUNDLE_ID=com.example.t3nitro \
    T3NITRO_DISPLAY_NAME="My Nitro" T3NITRO_ENTITLEMENTS_SUFFIX=.personal build
  ```

  The extensions get `.widget` and `.share` (Debug adds `.dev`), and the App Group is
  `group.$(T3NITRO_BUNDLE_ID)`. Pick the entitlements for the team that signs:

  - No suffix: upstream's full set, including universal links for `app.t3.codes`.
  - `.fork`: the full set without upstream's universal-link domain, for a fork's own App IDs on a
    paid team. The app's App ID needs Push Notifications and Sign in with Apple, and all three
    App IDs need the App Group.
  - `.personal`: only the app's Keychain group, for a Personal Team. There is no push, Sign in with
    Apple, universal links, or App Group, so widgets and the share extension cannot read the app's
    data.

  On Android, set the Gradle properties `t3nitro.applicationId` and `t3nitro.appName`, which default
  to `com.t3tools.nitrotrial` and "T3 Code". Pass them as `-P` flags to `./gradlew`; `nitro-ui android`
  does not forward `-P`, so put them in `~/.gradle/gradle.properties` for it. The Kotlin `namespace`
  stays `com.t3tools.nitrotrial`: provider authorities follow the application id, and components
  keep their classes in the namespace. Leave out `app/google-services.json` unless it has a client
  for the fork's id, since a mismatched file fails the build (without it, push stays off). The
  `app.t3.codes` link filter will not verify for a fork's signing key, so those links open in the
  browser.
