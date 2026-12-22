Development uses the repository-root assets directory; both native release scripts use their own directory directly.
Place an optional PPTX with exactly two slides in presentation order (Fab, Subfab).
Each slide must inherit one embedded picture from its layout or master, either a picture shape or an image background fill. Pictures placed directly on slides are ignored. Place textboxes, rectangles and ellipses on the slides.
Multiple PPTX files are an error; temporary PowerPoint ~$ files are ignored.
Optional reference SVGs and same-name calibration JSON: PSD_base.svg / PSD_base.json and 1-3-Octave_base.svg / 1-3-Octave_base.json. JSON calibration maps the SVG viewBox plot rectangle to linear or logarithmic X/Y data axes. Native releases embed both SVG and JSON pairs at build time; missing JSON disables coordinate picking for that chart.
Named scenes use presentation-name.json; notes use presentation-name.csv (three columns, no header: machine name, 14-digit timestamp, note).
Only new valid paired SVG measurements add empty note rows. A legacy header is removed on sync. Existing notes are preserved.
Keep the 14-digit timestamp as text when editing in Excel.
Builds do not copy, clean or overwrite actual PPTX, SVG, CSV or JSON user files.
Original PPTX is never served by HTTP.

index.html is the shared page; Node reads it directly. Both native releases embed its bytes and the two optional reference SVGs as Base64 at build time; missing SVGs produce a warning and stay unavailable. Native releases never read these three static resources from the runtime data directory.
The build generates only FACInotFancy_osascript.js and FACInotFancy_cscript.js; Windows native DLL/manifest are built separately into dist; existing legacy dist/assets and engineering data are not removed or copied.
