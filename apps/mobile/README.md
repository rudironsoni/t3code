# R3 Code Mobile

R3 Code is the independently signed mobile client for this fork. It connects to T3 Code
servers. Upstream store installations cannot receive R3 Code updates.

## Quickstart

> [!NOTE]
> Use a development client for Metro. The standalone preview runs without Metro or Expo Go.

This app has three variants:

- `development`: Expo dev client, installable side-by-side as `R3 Code Dev`
- `preview`: persistent internal preview build, installable side-by-side as `R3 Code Preview`
- `production`: store/release build as `R3 Code`

Run commands from `apps/mobile`.

T3 Connect is optional and disabled in a fresh clone. Public configuration belongs in the
repository-root `.env` or `.env.local`, not an `apps/mobile/.env` file. See
[`../../.env.example`](../../.env.example).

## Development

For simulator, emulator, or Android phone development, boot or connect a device, then install the
native client that matches this checkout before starting Metro:

```bash
vp run mobile:install ios [simulator-udid]
# Or: vp run mobile:install android [emulator-or-phone-serial]
vp run dev:client
```

The device argument can be omitted when exactly one device is booted or connected. The helper
compares this checkout's Expo fingerprint and the installed binary with its last install record,
and reuses a matching client. Otherwise it installs the build for that fingerprint from
`~/.cache/t3code/native-clients/artifacts`, then the shared task cache, and builds only when
neither has it. The upstream Blacksmith workflow is restricted to the upstream repository.
Use `T3_NATIVE_CLIENT_BUILD=local` on this fork unless you have configured a compatible runner.
One iOS simulator build serves every iPhone and iPad simulator, and one APK per ABI (x86_64 or
arm64-v8a) serves every emulator and phone of that ABI. Build output goes to the log file it prints
(`T3_NATIVE_CLIENT_VERBOSE=1` streams it instead). Builds are shared back when your task-cache login
(`bash infra/task-cache/install.sh`) can write. `T3_NATIVE_CLIENT_CACHE=read` skips the upload and
`off` skips the shared cache. Physical iPhones still use `vp run ios:dev`.

A machine that must never build native clients (one short on memory, or shared with other work)
can make this helper remote-only: create an empty `~/.config/t3-task-cache/remote-only` file, or set
`T3_NATIVE_CLIENT_BUILD=remote`. The file wins over `T3_NATIVE_CLIENT_BUILD=local`, and a file the
helper cannot check counts as present. It still uses installed clients, local and shared cache hits,
and Blacksmith builds (which need the task-cache login and a `gh` that may dispatch the workflow).
When those miss, it fails with the next steps instead of building here or on EAS. Running
`vp run android:dev`, `expo run`, or `./gradlew` directly is not affected.

`--session <name>` installs into an agent-device session opened elsewhere, such as a device pool
or a cloud simulator, instead of a local device: `vp run mobile:install android --session pool-1
--metro http://<this-machine>:8081`. Android defaults to x86_64. Use `--abi arm64-v8a` for ARM.
With a `ci-reader` login, the session host can download the client directly from the shared cache.
If that login is missing or the download fails, the helper resolves the client as for a local
install and sends it to the device. The writer token stays on the caller's machine.
Use `--prepare` to resolve the client before starting a device lease.

For a read-only decision, run `node ../../scripts/mobile-native-client.ts check <ios|android>
[device]`: exit 0 means compatible, 2 means an install is needed, and 1 means an operational error.
An externally installed client is unverified until the helper installs it once.

Start Metro for an already verified dev client:

```bash
vp run dev:client
```

Metro keeps its transform cache between ordinary starts. If the cache itself is causing stale or
invalid output, clear it for one development-client start:

```bash
vp run dev:client:reset
```

Run that reset once after installing or changing the Uniwind dependency patch. Cached transforms
can otherwise reference its previous pnpm package path. Ordinary Metro starts still keep the cache.

Component edits use Fast Refresh. See [mobile development lifecycle](../../docs/internals/13_mobile-development.md)
before changing runtime ownership or refresh behavior.

Build and run the local iOS dev client:

```bash
vp run ios:dev
```

After changing a native dependency patch, rerun CocoaPods before rebuilding an existing iOS
project. pnpm gives each patch hash a new package path; Pods can otherwise keep compiling the
previous directory.

If your Xcode account only has a Personal Team, use a bundle identifier you control and opt into the
reduced-capability local build. Personal Team builds omit the widget and share extensions, push
entitlement, and native Sign in with Apple entitlement; builds without this opt-in are unchanged.

```bash
T3CODE_IOS_PERSONAL_TEAM=1 \
T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.example.r3code.dev \
vp run ios:dev
```

Build and install a self-contained Release app that does not need Metro:

```bash
vp run ios:release
```

The Personal Team equivalent also needs a unique bundle identifier:

```bash
T3CODE_IOS_PERSONAL_TEAM=1 \
T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.example.r3code \
vp run ios:release
```

Build and run the local iOS preview app:

```bash
vp run ios:preview
```

Inspect the resolved Expo config for a variant:

```bash
vp run config:dev
vp run config:preview
```

Run static checks for mobile native code:

```bash
node ../../scripts/mobile-native-static-check.ts
```

The native lint task runs SwiftLint for Swift plus ktlint and detekt for Kotlin. Missing native tools are reported as warnings and skipped locally. CI installs the default toolset from `apps/mobile/Brewfile` before running the native checks.

## R3 Code Preview

Use the internal `preview` build as the everyday app. The separate `preview:dev` profile
includes developer tools and shares the preview identifier. Installing it replaces the standalone
preview. Development and production have their own channels and identifiers.

| Variant     | iOS bundle and Android package | Scheme         | Runtime     |
| ----------- | ------------------------------ | -------------- | ----------- |
| development | com.rudironsoni.r3code.dev     | r3code-dev     | appVersion  |
| preview     | com.rudironsoni.r3code.preview | r3code-preview | fingerprint |
| production  | com.rudironsoni.r3code         | r3code         | fingerprint |

### Connect the Expo project once

1. From `apps/mobile`, use EAS CLI 18.4 or newer. Run `eas login` and `eas whoami`.
   In the Expo dashboard select `rudironsoni`, find or create the project with slug `r3code`
   and display name **R3 Code**, then copy its UUID from project settings.
2. Add `R3CODE_EAS_PROJECT_ID=<UUID>` to the repository root's ignored `.env.local`.
   This links the dynamic config and sets the update URL. Local work without a project has
   updates disabled. Never run an initializer that writes a second project ID.
3. Check that `eas project:info` shows **@rudironsoni/r3code** and the same UUID. Stop on
   any mismatch. Put that public UUID in every EAS environment you use. For preview run
   the following once, substituting the same UUID. Use `eas env:update` for existing entries.

```bash
eas env:create --environment preview --name R3CODE_EAS_PROJECT_ID --value '<UUID>' --visibility plaintext
eas env:create --environment preview --name APP_VARIANT --value preview --visibility plaintext
eas env:list --environment preview
```

Keep local and EAS native settings identical. Build profiles select the variant, while an update
needs the variant too. Do not set a global `APP_VARIANT` for all environments.
Development also accepts `MOBILE_VERSION_POLICY=fingerprint`. Preview and production always
use fingerprints. Keep tokens, store keys and signing credentials out of public configuration.

### Sign and install

Use a paid Apple Developer team for internal distribution. Optionally select it with
`R3CODE_APPLE_TEAM_ID` locally and in EAS. In the signing prompts verify the preview bundle,
its `.widgets` and `.sharing` targets, the shared group `group.com.rudironsoni.r3code.preview`,
push, and Sign in with Apple. The keychain uses the signing prefix and selected bundle.
Register the iPhone before generating ad hoc provisioning profiles. Use EAS-managed credentials
or supply your own. Select your own Android keystore and retain it across upgrades.

```bash
eas device:create
vp run eas:ios:preview
# Optional, after iOS finishes
vp run eas:android:preview
```

Install each finished build from its EAS install page. Record its build ID and runtime version.
No store submission is involved. Production and TestFlight require separate store records and
credentials before submission. The Personal Team flags above are for local builds only.

### Publish compatible changes

Use the same OS, package manager, environment, and dependency versions as the build when
comparing fingerprints. A different host can give a different hash. Compare each platform
with the **installed** build, even if a newer one exists.

```bash
eas channel:view preview
eas build:view '<installed-build-id>' --json
APP_VARIANT=preview eas fingerprint:generate --platform ios --environment preview --json
# Repeat for Android if installed. Publish only to compatible platforms.
vp run eas:update:preview --platform ios --message '<description>'
```

Use `--platform all` when both match. The script sets the preview variant, channel and environment
and requires a linked project. Confirm the preview channel points to the intended branch.
Expo matches platform and runtime within that channel. JS, styling and bundled asset changes
usually qualify. Launch online to download, then cold-launch again. Existing background
installation can apply the update sooner. Startup checks stay on with zero cache wait.

If the hash differs, build and install a new preview for that platform first. SDK, React Native,
native modules and patches, Pods, Gradle, native assets, permissions, entitlements, plugins and
embedded widget layouts can change the runtime. Never override a mismatch to force delivery.

Expo applies extra fingerprint inputs to both platforms. Changes to either embedded widget
layout, the widget logo or the Android notification icon can require both builds. Ordinary
screen code and live widget data are outside that list.

### Optional integrations

- Set `T3CODE_ANDROID_GOOGLE_SERVICES_FILE` to a matching Firebase file path for Android push.
  Use an EAS file variable and supply FCM delivery credentials separately. Keep the file private.
- Set `R3CODE_APP_LINK_HOST` only after hosting Apple and Android association files for your
  team, app IDs and signing fingerprints. It enables HTTPS thread links. The fork claims no
  upstream domains. Scanning T3 Code pairing QR payloads still works at the parser level.
- T3 Connect, Clerk, Google OAuth, relay push and telemetry are independent services.
  The root example enables upstream services when copied wholesale. Configure compatible
  clients, redirect schemes, team IDs and push routing separately. Upstream passkeys and
  universal links need cooperation from their domain owners. Direct server connections do
  not need these accounts. Existing T3CODE_* names are shared configuration keys.
- After manual builds and explicit approval, configure GitHub variable `R3CODE_EAS_PROJECT_ID`
  and secret `EXPO_PREVIEW_TOKEN`. Enable `R3CODE_PREVIEW_CD=true` only when both platforms
  have working noninteractive credentials. The main workflow checks the latest finished
  standalone preview per platform, then publishes or builds serially. Remove the flag to stop
  future runs. The separate PR workflows require `R3CODE_PR_PREVIEWS` or
  `R3CODE_FORK_PR_PREVIEWS` and their own runner and review setup. Leave both disabled for
  personal distribution. Upstream store workflows remain restricted to upstream.
