# FANS & POWER module

**For:** laptop owners who want fan curves and power control

## Tabs / features
- Fan presets, curves, NitroSense-style controls, fan health check
- Background regulator (HyperCore --regulator scheduled task), night quiet hours, load thresholds, regulator timeline
- Fan eggs (or move to fun)

## Files that move here
renderer: afterburner.js (write parts), thermal.js (presets part), fan-eggs.js
core/: FanHealth.cs, regulator code, Acer WMI calls (root\WMI AcerGamingFunction)

## Settings, dock, phone, HyperCore pieces
- Settings > HARDWARE page
- Phone WHEN CLOSED card (regGet/regPower)
- One sub-module per brand: Acer (today), Lenovo Legion, ASUS ROG, MSI, Dell/Alienware, HP Omen, desktop boards (LibreHardwareMonitor)

## Open questions
- Rename the Program Files\HYPERSPACE Core folder before release (name clash with the product)
- Needs admin: install flow must explain it
