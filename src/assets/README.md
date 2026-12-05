Development uses src/assets; standalone dist/main.js uses dist/assets.
Copy your workbook, SVG/CSV folders and scene JSON explicitly when switching
between them. Builds create the release directory but do not copy user data.

Place an optional XLSX workbook with exactly 2 sheets here.
Each sheet must contain exactly 1 embedded picture. Multiple XLSX
files are an error; temporary Excel ~$ files are ignored.

The right pane uses exactly these optional SVG filenames:
- PSD_base.svg
- 1-3-Octave_base.svg

For each workbook, named scenes are stored beside it in a JSON file with
the same base name (for example, luoD.xlsx -> luoD.json). The sidecar is
created only when the first scene is saved; reading the scene list does
not create it. These JSON files are local user data and are git-ignored.

Original XLSX is never served by HTTP. No GLB or Service Worker is required.

The matching workbook-name CSV has three columns: 文本框,时间,备注.
New valid paired SVG measurements add empty note rows; existing notes are never
replaced by discovery. Keep the 14-digit timestamp as text when editing in Excel.
