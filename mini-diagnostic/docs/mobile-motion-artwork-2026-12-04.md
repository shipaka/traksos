# Motion, artwork and Android insets — 2026-12-04
- Screen entry: 260 ms ease-in/out, 24 ms initial delay, 8 dp translation, fade; no overlapping diagnostic compositions, no transport delays. Android animation scale is respected by Compose.
- Cold start: 1250 ms presentation, approved no-caption artwork, horizontal activity line (not a fabricated percent), safe area. Reused the existing less-compressed main app WebP (400036 bytes versus 84490; same composition without vehicle manufacturer text). No claim of new 4K artwork.
- Logo: preserve approved design; convert baked dark raster matte to alpha in dark-theme rendering. Original source retained. A true high-resolution vector master still needs approval and visual verification.
- Insets: explicit edge-to-edge plus safe drawing padding on activation, normal navigation, demo and splash controls; IME padding on activation; dark legacy bars. Test three-button and gesture navigation, cutout, landscape, large fonts and keyboard.
- Horizontal loading lines only while genuine activation, update check or adapter probe is pending; simulated scans remain marked demo.
- Required device checks: startup and transitions video, logo edge quality, artwork on portrait/landscape, 360dp and large-font screens, navigation bar clearance, actual signed update and diagnostic regressions. No emulator or physical device used in this change.
