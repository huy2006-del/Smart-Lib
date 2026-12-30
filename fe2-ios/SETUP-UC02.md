# FE2 iOS foundation and UC02 demo

## Scope
Expo SDK 58, React Native and TypeScript application owned by FE-iOS (TV1).
Routes live in `src/app/`; UC02 components and services live in `03-vi-tai-khoan/`.
Existing team READMEs and module placeholders are preserved.

## Setup
Run commands from `fe2-ios/` (not the monorepo root). Node.js and npm are required.

```sh
npm ci
npx @expo/agent-cli status
npx @expo/agent-cli dev --ios
```

The dev command generates ignored Expo type declarations before type checking a clean checkout. An iOS simulator requires macOS with Xcode. On a physical iPhone, follow the CLI connection instructions for Expo Go. No iPhone test has been performed.

```sh
npx @expo/agent-cli typecheck
npx @expo/agent-cli lint
npx @expo/agent-cli smoke --ios
```

Install any additional packages with `npx @expo/agent-cli install <package>`.
Do not commit dependencies, `.expo`, nested `.git`, environment files, credentials or personal editor settings.

## UC02 demo
Open route `/uc02-demo` (deep link `smartlibraryios://uc02-demo`) after starting the app.

1. Check the DEMO banner and policy version DEMO-1.
2. Choose "De sau": profile remains visible; borrowing and printing are restricted.
3. Open the policy, check the consent checkbox, and accept. Refreshed mock permissions become available.
4. Change the version using the demo toolbar. DEMO-2 requires consent again.
5. Reset the demo to clear in-memory consent.

UC02 uses an in-memory mock and has NO Backend connection or persistent consent storage.
`createProfileConsentApi` is an unconnected adapter for `/me` and `/me/consents`; actual authentication, approved policies and Backend contract verification remain pending. UI permission checks never replace Backend authorization.

## Validation and remaining work
- Dependency installation via `npm ci`: passed.
- Expo status: SDK 58.1.5, CNG, Expo Go compatible.
- TypeScript: passed after ignored Expo declarations were generated/copied locally.
- ESLint: no errors; two duplicate-import warnings in `_layout.tsx`.
- Node assertions on mock service: passed consent gating/acceptance, overdue restriction, version mismatch, network failure, unapproved API policy rejection and malformed response rejection.
- iOS smoke: NOT passed on Windows. Simulator tooling `xcrun simctl` is unavailable; bundle probe reported `fetch failed`. No runtime or screenshot verification completed.
- iPhone testing: NOT performed.
- npm audit: three moderate findings in `expo -> @expo/fingerprint -> minimatch`. Do not apply the suggested force fix: it proposes an incompatible downgrade to Expo SDK 52. Review a compatible upstream fix separately.

Before opening a review PR, resolve the bundle probe, run iOS smoke on a supported host/device, and document the outcome. Backend integration and real iPhone checks remain pending.

## Week 2 update
See [WEEK2-UC02-REPORT.md](WEEK2-UC02-REPORT.md) for the current implementation, contract comparison and validation.
Run `npm run test:uc02` for component/service tests. The earlier validation section above describes the PR #30 baseline, not the week 2 results.

Manual validation (reported by the user on 2026-12-30): all UC02 mock scenarios passed in Chrome emulating iPhone 16 Pro Max. Native iPhone validation remains pending.
