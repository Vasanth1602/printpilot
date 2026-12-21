// Local Windows integration check. Never falls back to the default printer.
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");

const address = "127.0.0.1:43192";
const root = path.resolve(__dirname, "../../local-print-test");
const output = path.join(root, "result.pdf");
const sample = fs.readFileSync(path.join(root, "input.pdf")).toString("base64");
const qzClient = fs.readFileSync(
  path.join(process.env.ProgramFiles, "QZ Tray/demo/js/qz-tray.js"),
);
const page = `<!doctype html>
<meta charset="utf-8"><title>PrintPilot · Virtual printer check</title>
<style>
body{margin:10vh auto;padding:32px;max-width:700px;background:#f3f6fb;color:#142345;font:18px/1.55 system-ui}
small{color:#2456b5;font-weight:700}h1{font-size:32px} code,pre{display:block;background:white;padding:16px;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
button{background:#174acd;color:white;padding:12px 24px;border:0;border-radius:8px;font:inherit;cursor:pointer}
</style>
<small>PRINTPILOT &nbsp; / &nbsp; LOCAL TEST</small>
<h1>Microsoft Print to PDF</h1>
<p>Pages 2–4 of 10 · A4 portrait · Grayscale · One copy</p>
<p>Review the QZ Tray prompts for this local test. Save the PDF to</p>
<code>${output}</code>
<pre id="progress">Starting…</pre>
<button id="retry" hidden>Retry test</button>
<script src="/qz.js"></script>
<script>
const log = document.querySelector('#progress');
const button = document.querySelector('#retry');
function report(message) {
  log.textContent += '\\n' + message;
  fetch('/status', {method:'POST',body:message}).catch(()=>{});
}
async function run() {
  button.hidden = true;
  try {
    const target = 'Microsoft Print to PDF';
    if (!qz.websocket.isActive()) await qz.websocket.connect({host:'localhost', retries:0});
    report('Connected to QZ Tray ' + await qz.api.getVersion());
    const printer = await qz.printers.find(target);
    if (printer !== target) throw new Error('Required virtual queue unavailable');
    report('Verified ' + printer);
    const config = qz.configs.create(target, {copies:1, units:'mm',
      size:{width:210,height:297},orientation:'portrait',colorType:'grayscale',
      duplex:false,jobName:'PrintPilot virtual check'});
    const pdf = await (await fetch('/sample')).text();
    await qz.print(config,[{type:'pixel',format:'pdf',flavor:'base64',data:pdf,
      options:{pageRanges:'2-4'}}]);
    report('Job submitted. Save the output to the path above for verification.');
  } catch (error) {
    report(String(error));
    button.hidden = false;
  } finally {
    if (qz.websocket.isActive()) await qz.websocket.disconnect();
  }
}
button.onclick = run;
run();
</script>`;

http
  .createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    if (
      req.headers.host !== address ||
      req.headers["sec-fetch-site"] === "cross-site"
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.url === "/status" && req.method === "POST") {
      req.once("data", (data) =>
        console.log(JSON.stringify(data.toString().slice(0, 350))),
      );
      res.writeHead(204).end();
      return;
    }
    if (req.url === "/qz.js")
      res.writeHead(200, { "Content-Type": "text/javascript" }).end(qzClient);
    else if (req.url === "/sample")
      res.writeHead(200, { "Content-Type": "text/plain" }).end(sample);
    else if (req.url === "/")
      res.writeHead(200, { "Content-Type": "text/html" }).end(page);
    else res.writeHead(404).end();
  })
  .listen(43192, "127.0.0.1", () => console.log("http://" + address));
