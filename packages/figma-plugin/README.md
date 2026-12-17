# UTest Sync — Companion Figma Plugin

Plugin pendamping resmi untuk mengirim frame dan interaksi prototype Figma ke **UTest** tanpa batasan rate limit REST API (berfungsi penuh di akun **Figma Starter/Gratis**).

## Cara Build
```bash
pnpm --filter @utest/figma-plugin build
```

## Cara Pasang di Figma Desktop
1. Buka **Figma Desktop** → buka file desain yang ingin diuji.
2. Klik menu **Plugins → Development → Import plugin from manifest...**
3. Pilih file `packages/figma-plugin/manifest.json`.
4. Jalankan plugin **UTest Sync** dari menu **Plugins → Development → UTest Sync**.
5. Salin **URL Server** dan **Token Sync** dari Step 1 Study Builder di UTest, lalu klik **Sync ke UTest** (atau klik **Unduh JSON** untuk impor offline).
