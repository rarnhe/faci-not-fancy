Development uses the repository-root assets directory; JXA release scripts use their adjacent assets directory; WSH uses its own directory directly.
Place an optional XLSX workbook with exactly 2 sheets and one embedded picture per sheet.
Multiple XLSX files are an error; temporary Excel ~$ files are ignored.
Optional reference SVGs: PSD_base.svg, 1-3-Octave_base.svg.
Named scenes use workbook-name.json; notes use workbook-name.csv (three columns, no header: machine name, 14-digit timestamp, note).
Only new valid paired SVG measurements add empty note rows. A legacy header is removed on sync. Existing notes are preserved.
Keep the 14-digit timestamp as text when editing in Excel.
Builds do not copy, clean or overwrite actual XLSX, SVG, CSV or JSON user files.
Original XLSX is never served by HTTP.

index.html is the shared page; Node/JXA read it directly. WSH embeds its bytes and the two optional reference SVGs as Base64 at build time; missing SVGs produce a warning and stay unavailable. WSH never reads these three static resources from the runtime data directory.
The build copies only index.html and README.md to dist/assets, not engineering data.
