# Screenshots

Drop the actual PNGs in this folder with these exact filenames so the main README links resolve:

| Filename | What it should show |
|----------|---------------------|
| `alpha-scanner.png` | The Alpha Scanner panel after a universe scan — multiple trade plan cards visible, ideally showing the confluence score, stop basis (e.g. "ATR(14) + Gann S1"), the three targets, and a sensible R:R |
| `monte-carlo.png` | The Monte Carlo panel after running a simulation on a liquid ticker (AAPL, SPY) — probability cone + distribution histogram both visible; bonus if VaR/CVaR card and target-hit probability are in frame |

## Capture tips

- **Resolution:** 1600–1920 wide is ideal. Avoid 4K (huge files, blurry when downscaled).
- **Format:** PNG. Use `pngquant --quality 60-80` or similar to keep each under ~400 KB so the repo stays lean.
- **Mac:** `Cmd+Shift+4` then space, then click the window → produces a tight crop with the dark drop shadow.
- **Browser zoom:** 100%. The dark theme + glowy accents look best at native scale.
- **Data:** use a real ticker with a clean signal (e.g. AAPL on a clear trend day) so reviewers see the system doing meaningful work, not a flat chart.

Once committed, the images automatically render in the main README.
