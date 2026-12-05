Development uses src/assets; the native release scripts use their adjacent assets directory.
Place an optional XLSX workbook with exactly 2 sheets and one embedded picture per sheet.
Multiple XLSX files are an error; temporary Excel ~$ files are ignored.
Optional reference SVGs: PSD_base.svg, 1-3-Octave_base.svg.
Named scenes use workbook-name.json; notes use workbook-name.csv (文本框,时间,备注).
Only new valid paired SVG measurements add empty note rows. Existing notes are preserved.
Keep the 14-digit timestamp as text when editing in Excel.
Builds do not copy, clean or overwrite actual XLSX, SVG, CSV or JSON user files.
Original XLSX is never served by HTTP.

index.html is the shared application page; the host reads it directly at runtime.
The build copies only index.html and README.md to dist/assets, not engineering data.
