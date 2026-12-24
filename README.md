# Zeta 3D v1.0.0

Explore successive applications of the Riemann zeta function in **Floors** or map its magnitude as a 3D surface in **Seabed**. The site uses WebGL 2 and computes the grid in a Web Worker. All code, fonts and licenses are local.

## Open the app

[Launch Zeta 3D in your browser](https://zeta3d.pages.dev/)

The repository contains a ready-to-serve static site. Serve `index.html` over HTTP or HTTPS so the browser can load the JavaScript modules and Web Worker. No build step is required.

**Local preview** — Start Docker, then run the command for your shell from the project root. Open [localhost](http://127.0.0.1:8080/) in your browser. Press Ctrl+C to stop the server.

**Windows (PowerShell)**

```powershell
docker run --rm -p 127.0.0.1:8080:80 -v "${PWD}:/usr/share/nginx/html:ro" nginx:stable-alpine
```

**Linux and macOS (Bash or Zsh)**

```sh
docker run --rm -p 127.0.0.1:8080:80 -v "$(pwd):/usr/share/nginx/html:ro" nginx:stable-alpine
```

**Static hosting** — Publish `index.html`, `logo.svg`, `LICENSE`, and the `css/`, `js/` and `vendor/` directories together. Keep the directory structure intact.

For offline use without a server, [build the standalone HTML file](#optional-builds).

## Navigate

| Action | Input |
| --- | --- |
| Pan | Drag with the primary mouse button (hold Alt while tracing), use two fingers, or press WASD or the arrow keys |
| Look around from the current position | Drag with the secondary mouse button |
| Orbit the structure | Shift + primary drag, one finger or Auto-rotate |
| Move backward or forward | Scroll down or press Q to move backward. Scroll up or press E to move forward. Hold Shift for 10× larger steps |
| Inspect | Click or tap a connector or a point, depending on the selection mode |
| Clear a selection | Esc, Back to controls or a click on the background |
| Reset the camera | R or the frame button beside the camera menu |
| Show part of the structure | Move the Top floor slider |
| Change the number of iterations | Use Floors, which includes the starting floor |

Hold a navigation key to keep moving. Keyboard navigation pauses while editing a field or using a slider.

Changing the grid, floors, spacing, filters or display settings keeps the camera in place. A custom trace also keeps your view. Choose **Front** to fit the visible structure in the frame or **Top** to look down at the floors. If you were viewing only the lower floors, the same top floor stays visible as long as it exists.

The wheel and Q/E keys move the camera along the viewing direction, independent of the pointer position. Each step covers a fixed distance for the current scene, even when you pass through the center. The field of view stays fixed. Right drag turns the camera in place with the same sensitivity at any distance. Press R to return to the initial view.

## Seabed

Select **Seabed** in the header to start sampling. Its independent grid starts at −50 to 20 on the real axis and −20 to 100 on the imaginary axis. Seabed remembers its last valid bounds and sampling step in this browser. If local storage is unavailable, it remembers them until you reload the page. Switch back to **Floors** to recover your camera and selection. A running function trace pauses and can be resumed on return.

Each sample at `s = x + iy` has depth `|ζ(s)| × Depth factor`. At the default factor of 1, sinking one meter is the same distance as one side of a grid square. The zeros at −2, −4 and −6 reach the green surface at 0 m. At the origin ζ(0) = −0.5, so the depth is 0.5 m. Undefined samples such as the pole at 1 leave holes in the mesh.

- **Sampling step** starts at 0.1. Tiles appear from the sample closest to the origin outward. You can navigate and inspect the surface as it fills in. The minimum step is 0.01 and each grid can contain up to 4,004,001 samples. Larger grids use more memory and GPU time.
- **Maximum depth** starts at 10 m and can be raised to 100,000 m. The green-to-light-blue gradient spans the displayed depths. Deeper samples share the light-blue bottom. Changing either depth control reuses the calculated magnitudes. Press **R** to fit the new depth in view.
- **Grid**, **Axes** and **Critical line** mark the reference plane at 0 m. Click or tap the surface to inspect a sample, its ζ value, magnitude, full depth and visible depth. Press **Esc** or click the background to clear the selection.

### Read the terrain

In **Terrain → Palette**, **Depth** keeps the green-to-light-blue depth scale. The other palettes compare the components of the result `ζ(s) = a + bi`. Orange means the real part wins, blue means the imaginary part wins, and white marks equality, including zeros. Click a sample to see the comparison.

- **|Re| vs |Im|** compares absolute values. For −3 + 2i, the real part wins because 3 > 2.
- **Re vs Im** keeps the signs. For −3 + 2i, the imaginary part wins because 2 > −3.

Color intensity follows the relative difference, scaled by `|ζ(s)|` for absolute values and `√2 × |ζ(s)|` for signed values. Changing palettes reuses the samples and leaves heights unchanged. The comparison remains visible even where the depth is clipped.

**Contour lines** connect equal depths every 0.5 m by default. Every fifth contour is darker. In the Top view, closely spaced lines indicate a steep descent. No contours are drawn across the clipped flat bottom. **Surface grid** follows the terrain along constant real and imaginary coordinates, initially one unit apart. You can adjust either spacing independently.

**Relief shading** uses a low side light. Move **Light direction** to see folds from different angles while keeping the camera fixed. Turn off relief shading and both terrain guides to return to the original lighting and colors. These controls reuse the current samples.

### Zero markers

Gold pennants mark the trivial zeros at negative even integers. Coral pennants mark the known critical-line zeros in the displayed range. The app stores the first 29 positive ordinates and mirrors them across the real axis. Conjugates share the same number. Click a buoy to see its type, number and coordinates. The displayed zero is the mathematical value at the root, whose coordinates are shown to finite precision.

The mesh reaches 0 m at known zeros even between samples. Extra vertices are independent of the progress count. If a zero lies past the last full step, the grid includes a shorter final interval to reach the corresponding bound. Hide all buoys or either group under **Zero markers** without changing the surface.

## Read the structure

Floor 0 contains the input values. In **Top** view, the real axis increases to the right and the imaginary axis increases upward. Each segment ends at the result of applying ζ to the value below it. The starting imaginary part determines the path color. The scene opens in **Close-up** view looking down toward floors 0 and 1, with 20 floors (0–19), a spacing of 5 and 3% connector opacity.

- **Initial grid** samples a rectangle with independent real and imaginary ranges. The defaults of −20 to 20 on both axes and a step of 0.5 give 6,561 starting points. **Point** mode starts with **All floors** visible and **Priority floor** set to 0.
- **Path colors** stay fixed around zero. Violet marks Im = −10, blue marks 0 and cyan marks +10. Extending the range beyond +20 stretches only the cyan-to-mint transition. Extending it below −20 stretches only the pink-to-violet transition. Smaller ranges show the corresponding part of the palette.
- **Grid** marks integer coordinates. In Linear mode each cell is 1 × 1. Grid step independently controls the spacing of the sampled inputs.
- **Points** reveals **Show points on**. Choose **All floors** or a single floor starting at **Floor 0**. Only visible points can be picked. Connectors and the highlighted path keep their full visible range. Lowering **Top floor** temporarily hides points above it. Removing the chosen floor with **Floors** restores **All floors**.
- **Dim connectors** keeps the background lines at 9% of the chosen opacity, just as when a path is selected. The selected path stays bright. Clear the selection to return to the chosen display mode.
- **Compressed** maps radius r to `R × log(1 + r) / log(1 + R)`, where R is the largest absolute grid bound. This preserves direction and curves the grid lines. Calculations, filtering and the table always use the original values.
- **Critical line** draws Re(s) = ½ in amber on every floor, in either scale. **Only paths starting on the line** samples exactly ½ + it on floor 0. Later floors use the calculated values. The line can be displayed independently of the grid.
- **Zero line** marks 0 + 0i in coral and **One line** marks 1 + 0i in green. Each vertical line has a marker on every visible floor. Both start off and can be toggled independently of each other, the axes, the grid and the radius filter.
- **Radius filter** starts at 15 with **Show partial paths** enabled. Each path is drawn up to its first exit or interruption. Turn this option off to keep only complete paths within the selected radius. Leaving the radius does not prove divergence.

To inspect the full grid, choose **Point**, set **Show points on** to **Floor 0**, set **Top floor** to 0, select the **Top** view and turn off **Limit paths by radius**. Raise the top floor to follow the path through more iterations.

## Select or trace a number

**Connector** selects the nearest visible line segment. **Point** turns on the point markers. When multiple dots are within the click tolerance, **Priority floor** gives preference to the closest dot on that floor. Clear the field to pick the nearest visible dot on any floor. Turning off Points returns to Connector mode.

In **Point** mode, set **Priority floor** to the floor you want to trace on. **Show points on** filters the dots independently. For example, you can display points on floor 1 and drag across floor 0. Clearing **Priority floor** disables free tracing even when only one floor's dots are visible. Choose **Focus floor** to bring the priority floor into view. Press **R** to return to the base. Click between samples or beyond the initial grid to start a new path, even outside the radius filter.

Drag with the primary mouse button to calculate paths continuously. Each previous path leaves a gold point on the starting floor and every visible floor it reaches above. These points fade over 15 seconds and their connectors fade over 5 seconds. Release to keep the last selection or press Esc to clear it. Hold Alt while dragging to pan. Both scales use the original complex coordinates. The grid and its counts stay unchanged.

Tap **Ctrl** during a drag or start with **Ctrl** held down. After four pixels of movement, the coordinate that changed more determines the axis. Move along **Re** to fix the imaginary part, or along **Im** to fix the real part. The fixed coordinate snaps to the nearest multiple of 0.5 based on the point where you activated Ctrl, even outside the initial grid.

For example, starting at 0.48 − 5.999i, move along **Re** to keep Im at −6 or along **Im** to keep Re at 0.5. The moving coordinate changes continuously in either direction, regardless of the grid step. Tap **Ctrl** again or release the mouse to unlock. The lock follows the floor coordinates in any camera view. In **Compressed** mode the path follows the curved grid lines.

The picked point is mint. A sampled point shows its recorded path from floor 0 in yellow, including steps beyond the radius filter. The Top floor slider still controls how much is drawn.

For a custom point on floor 6, for example, yellow shows the forward steps beginning with ζ on floor 7. Blue shows one possible sequence of predecessors toward floor 0. The blue rows in the table are numerical estimates. Several values can lead to the same point. On the last floor only the downward path is available. Choose **Front** to see all visible floors together.

The backward search uses a bounded complex Newton iteration within ±20 on each axis, independent of the sampled grid. During a drag it tries the previous solution first. For each target w it accepts a candidate s only if |ζ(s) − w| ≤ 10⁻¹¹ × max(1, |w|). This check applies to individual steps. Errors can accumulate when iterating the entire path. A failed search stops the descent and does not rule out other solutions.

**Trace a number** accepts an independent complex input, including values between samples. Enter zero as the imaginary part to trace a real number. The app shows the calculated path, complex values and magnitudes. The temporary trace does not change the grid or its counts.

## Trace a function

**Trace a function** opens at x = 1/2, from 0 to 20 with Mirror on, a step of 0.01 and 50 pairs per second. All floors and Linear scale are selected. Press **Play** to trace the critical line in both directions or choose the left side of the equation and enter a different expression on the right. Each sample starts on floor 0 at x + iy, with x real and y imaginary. Each higher floor applies ζ once more.

| Equation | Start | End | Step | Result |
| --- | --- | --- | --- | --- |
| y = 1/2 | −2 | 3 | 0.01 | Choose Floor 1 to see ζ(x + 0.5i) |
| x = 1/2 | 0 | 500 | 0.05 | Follow the critical line beyond the grid with 10,001 samples |
| y = sin(2pi*x) | −1 | 1 | 0.005 | Trace a sine wave |
| x = 2y | 10 | −10 | 0.1 | Trace a line in descending order |

Use +, −, *, /, ^, parentheses and implicit multiplication such as 2x. Supported functions are sin, cos, tan (radians), exp, ln, log10, sqrt, abs, floor and ceil. Use pi (π), tau (τ), e, phi (φ) and gamma (Euler's constant) in the formula or in constant expressions for Start, End and Step.

**Play** starts the run. **Pause** or Esc pauses it. Change **End**, **Step** or **Speed** while playing or paused. Press Enter or leave the field to commit. Step is a positive distance along the independent axis, and Speed controls samples per second. The last step lands on End. Moving End to or behind the current position stops playback without reversing it. Extend End in the original direction and choose **Resume** to continue. **Restart** replaces the trace using the current settings.

**Mirror** evaluates the same formula along two intervals at once. Gold runs from Start to End and blue from Start to −End. For example, with x = 1/2, Start 0 and End 20, the two paths follow the critical line to 0.5 + 20i and 0.5 − 20i. Both use the same clock. Speed counts pairs per second. Step controls the gold trace and the blue step scales to reach its endpoint at the same time. When Start already equals −End the blue trace stays there. Changing End retargets both traces from their current positions. Toggle Mirror during or after playback to show or hide the paired history. Both traces share the 500,000-value budget.

**Show points on** isolates one floor and hides background points and connectors while retaining the guides. Switch back to **All floors** to restore the context. Drag to pan and use Shift + drag to orbit. The camera can move while playback continues. Connectors fade in five seconds. The gold points stay until you clear or replace the trace. **Clear** unlocks the equation and starting value. **Back to controls** returns to manual tracing.

Neither the initial grid limits nor the radius filter restricts function traces or manual dragging. Invalid or unsupported samples are skipped. A pole or a numerical stop ends only that sample's path. Each run has room for 500,000 complex values across all configured floors, including hidden floors. If a range would exceed that budget, increase Step or shorten End.

## Numerical limits

The evaluator uses double precision, Euler–Maclaurin summation, reflection and a local expansion near 1. A path stops at the pole, when a result rounds to 1, or when the next input falls outside the supported real range of −160 to 1,024 or imaginary range of −1,024 to 1,024. The inspector reports the reason. Very long segments are clipped before conversion to GPU coordinates. Iteration near a pole can amplify rounding errors.

Grid bounds range from −100 to 100. In Floors, a grid may have at most 40,000 starting positions and 500,000 values across all floors. Both modes align samples to the lower bounds and stop before exceeding the upper bounds.

## Source project

Run `node --test` with Node.js 24 in the source folder to check camera navigation and the calculations. The numerical tests include independent mpmath references calculated at 60 decimal digits.

### Optional builds

Git ignores the generated files `Zeta-3D.html` and `Zeta-3D-nginx.zip`. A fresh clone contains the source files to build them. Run the commands below from the repository root.

**Standalone HTML** — With Node.js 24 and npm installed, run these commands, then double-click `Zeta-3D.html` to open the app offline.

```sh
npm install --no-save --no-package-lock esbuild@0.25.12
node tools/portable.cjs
```

**Static site ZIP** — In PowerShell on Windows, create the archive with the following command. Extract it into the web server's document root or a subdirectory.

```powershell
tar -a -cf Zeta-3D-nginx.zip index.html logo.svg css js vendor README.md LICENSE
```

## License

Zeta 3D is a free and open-source project dedicated to mathematical exploration, research, and education.

You are free to use, modify, redistribute, and build upon this project for any purpose, including commercial use, without attribution or compensation.

This project was created out of curiosity and is shared freely with the hope that it may contribute to the understanding and exploration of mathematics.

The original code and documentation are licensed under [MIT No Attribution (MIT-0)](LICENSE).

Third-party components retain their own licenses. Three.js 0.180.0 and OrbitControls use the [MIT License](vendor/three/LICENSE). [Inter](vendor/inter/LICENSE) and [IBM Plex Mono](vendor/plex/LICENSE) use the SIL Open Font License 1.1.

Created by Sebastián Bandera, 2026.

Released under the MIT-0 license.
