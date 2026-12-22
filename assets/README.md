Development uses the repository-root assets directory; both native release scripts use their own directory directly.
Place an optional PPTX with exactly two slides in presentation order (Fab, Subfab).
Each slide must inherit one embedded picture from its layout or master, either a picture shape or an image background fill. Pictures placed directly on slides are ignored. Place textboxes, rectangles and ellipses on the slides.
Multiple PPTX files are an error; temporary PowerPoint ~$ files are ignored.
Each measurement directory must contain psd_base.svg, psd_base.json, 1-3-Octave_base.svg and 1-3-Octave_base.json. Names are case insensitive. Each new folder must match all four current SHA-256 hashes. Curves from an already active folder share the loaded references. Closing all curves clears this state. Scene JSON never stores the hashes.
Named scenes use presentation-name.json; notes use presentation-name.csv (three columns, no header: machine name, 14-digit timestamp, note).
Only new valid paired SVG measurements add empty note rows. A legacy header is removed on sync. Existing notes are preserved.
Keep the 14-digit timestamp as text when editing in Excel.
Builds do not copy, clean or overwrite actual PPTX, SVG, CSV or JSON user files.
Original PPTX is never served by HTTP.

index.html is the shared template. The build creates FACInotFancy.html, FACInotFancy_osascript.js and FACInotFancy_cscript.js without reference files. Open the standalone HTML in desktop Chrome or Edge and grant the project directory read/write access. Only the two native scripts and the Node development host start HTTP servers.
