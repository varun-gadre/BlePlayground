# Repository Guidelines

This Expo/React Native workspace targets Bluetooth experimentation; keep changes purposeful and small so the BLE flow stays traceable.

## Project Structure & Module Organization
`app/` holds file-based routes (`_layout.tsx`, `modal.tsx`, future screens). Shared UI primitives sit in `components/` (e.g., `haptic-tab.tsx`, `themed-*`). Hooks and BLE helpers belong in `hooks/`, while `constants/` centralizes colors, copy, and IDs. Static icons, fonts, and Splash assets live under `assets/`. Configuration (`app.json`, `tsconfig.json`, `eslint.config.js`) should only change when platform permissions or tooling genuinely need it.

## Build, Test, and Development Commands
- `npm start` (or `npx expo start`) boots Metro with QR/dev-menu options.
- `npm run android|ios|web` produces platform-specific build previews with Expo Router.
- `npm run reset-project` reinitializes the starter template; use only when intentionally wiping screens.
- `npm run lint` runs `expo lint`/ESLint against TypeScript sources; gate merges on a clean run.

## Coding Style & Naming Conventions
Use TypeScript, 2-space indentation, and React function components. Name files with kebab-case, while exported components/hooks stay PascalCase and functions camelCase (`useBleScanner`). Favor inline styles driven by theme helpers from `components/ui`. Run ESLint before pushing; add custom rules in `eslint.config.js` rather than per-file disables.

## Testing Guidelines
Adopt React Native Testing Library for component tests and Jest for hooks. Place specs next to the unit (`components/foo.test.tsx`) so Expo’s bundler can ignore them. Mock BLE devices via `react-native-ble-plx` adapters; never rely on real hardware in CI. Target critical flows (permission prompts, scan list rendering). Block merges if new code lacks direct coverage.

## Commit & Pull Request Guidelines
Commits should be imperative, ≤72 characters, and scoped (`Add device scan card`). Squash WIP noise locally. PRs need: concise summary, screenshots for UI shifts, reproduction steps for bug fixes, and linked issues. Mention testing done (`npm run lint`, device/OS). Keep outstanding TODOs tracked in the PR description rather than the code.

## Security & Configuration Tips
BLE permissions for Android (`android.permission.BLUETOOTH_SCAN/CONNECT`) and iOS usage strings live in `app.json`; update them whenever UI text changes. Do not commit environment secrets or device IDs—prefer `.env.local` referenced via `expo-constants`. Unpair test devices after demos to avoid leaking history in screen recordings.
