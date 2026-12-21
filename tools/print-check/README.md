# PrintPilot virtual printer check

This Windows test connects a browser to the installed QZ Tray client and targets
only **Microsoft Print to PDF**. It uses a synthetic ten-page document. It does
not change the default printer or queue settings.

## Run locally

Use Node.js, Python with PyMuPDF, QZ Tray 2.3 and the Microsoft Print to PDF
queue. Start QZ Tray, then run these commands from the repository root.

```powershell
python tools/print-check/fixture.py create
node tools/print-check/serve.cjs
```

Open http://127.0.0.1:43192/ once. Each page load requests a new test print.
Review the local connection and print prompts. Only grant temporary access to
the expected local test. Save to the full path shown in the browser. Stop the
server with Ctrl+C when finished.

Verify the new output with the following command. To check a different output
path, append it as a quoted argument.

```powershell
python tools/print-check/fixture.py
```

## Expected result

The PDF should contain exactly three portrait A4 pages, with original page
markers 2, 3 and 4 in order. Each page should have three grayscale patches.
The checker renders the output, so it can examine rasterized printer output.
If colour remains, record the driver behaviour before changing the app.

The queue accepting a job does not prove that the resulting pages are correct.
This test does not validate hardware duplexing, physical copy counts or paper
handling. Generated input and output files stay in the ignored local-print-test
directory.
