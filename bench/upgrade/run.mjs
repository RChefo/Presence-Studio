// A complete real upgrade in a Windows of its own: node bench/upgrade/run.mjs [phase…]
// Versions other than those of build.mjs: OLD, NEW and BETA in the environment.
//
// Needs the packages of build.mjs and the test machine: a container of dockurr/windows named ps-win,
// whose folder target/vm/shared is watched by agent.ps1 inside (machine/ has the files for it and the
// command that makes the machine). Nothing here touches the Windows it is started from.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const share = join(root, "target/vm/shared");
const kit = join(share, "kit");
const up = join(root, "target/upgrade");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The file server of the machine lets Windows remember what is in a folder, so new scripts would be seen minutes later. */
const forget = () => docker("exec", "ps-win", "sh", "-c", `grep -q 'directory leases' /etc/samba/smb.conf && exit
sed -i 's/^\\[global\\]/[global]\\n    smb3 directory leases = no/' /etc/samba/smb.conf
smbcontrol all reload-config
kill $(smbstatus -b | grep -oE '^[0-9]+' | sort -u) 2>/dev/null; true`);

/** Let the agent run a script and wait for its end. */
async function agent(kind, name, script, { ms = 600000, until } = {}) {
  const at = (ext) => join(share, kind, `${name}.${ext}`);
  for (const ext of ["txt", "done"]) rmSync(at(ext), { force: true });
  writeFileSync(at("part"), script);
  cpSync(at("part"), at("ps1"));
  rmSync(at("part"));
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    if (until?.()) return "";
    if (existsSync(at("done"))) {
      await sleep(300);
      return existsSync(at("txt")) ? readFileSync(at("txt"), "utf8").replace(/^\uFEFF/, "").trim() : "";
    }
  }
  throw new Error(`${name} did not end`);
}

const box = "$box = 'C:\\ps'; $node = \"$box\\node.exe\"\n";
const environment = `
$env:PRESENCE_STUDIO_DISCORD = '\\\\.\\pipe\\ps-upgrade'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
`;
/** The stand-ins for GitHub and Discord. */
const helpers = `${box}
Get-Process mock -ErrorAction SilentlyContinue | Stop-Process -Force
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*server.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Process "$box\\mock.exe" -ArgumentList '\\\\.\\pipe\\ps-upgrade' -WindowStyle Hidden -RedirectStandardOutput "$box\\discord.txt" -RedirectStandardError "$box\\discord-errors.txt"
Start-Process $node -ArgumentList "$box\\server.mjs $box\\packages" -WindowStyle Hidden
Start-Sleep 1
`;
const versions = [process.env.OLD ?? "0.1.0", process.env.NEW ?? "0.1.1", process.env.BETA ?? "0.2.0-beta.1"].join(" ");
const phase = (name) => `${environment}${box}& $node "$box\\windows.mjs" ${name} ${versions}\nexit $LASTEXITCODE\n`;

async function prepare() {
  const signed = readdirSync(join(up, "packages")).filter((n) => n.endsWith("-setup.exe.sig"));
  if (signed.length < 3) throw new Error("run build.mjs first");
  rmSync(kit, { recursive: true, force: true });
  mkdirSync(kit, { recursive: true });
  cpSync(process.execPath, join(kit, "node.exe"));
  for (const f of ["server.mjs", "windows.mjs"]) cpSync(join(import.meta.dirname, f), join(kit, f));
  cpSync(join(up, "packages"), join(kit, "packages"), { recursive: true, filter: (f) => !/\.(AppImage|deb|rpm)(\.sig)?$/.test(f) });
  cpSync(join(up, "ca.pem"), join(kit, "ca.pem"));
  cpSync(join(up, "mock.exe"), join(kit, "mock.exe"));
  const pnpm = join(root, "node_modules/.pnpm");
  const core = readdirSync(pnpm).find((n) => n.startsWith("playwright-core@"));
  cpSync(join(pnpm, core, "node_modules/playwright-core"), join(kit, "playwright-core"), { recursive: true });
  forget();
  // The names of GitHub lead to the machine itself, which trusts the certificate of the stand-in.
  // The first time this waits for the end of the installation of Windows.
  console.log(await agent("admin", "prepare", `
Import-Certificate -FilePath \\\\host.lan\\Data\\kit\\ca.pem -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null
$hosts = "$env:SystemRoot\\System32\\drivers\\etc\\hosts"
if (-not (Select-String -Path $hosts -Pattern 'release-assets' -Quiet)) { Add-Content $hosts "\`r\`n127.0.0.1 github.com\`r\`n127.0.0.1 release-assets.githubusercontent.com" }
# The machine is given the time of this zone. With another one its clock would be hours off after the power cut.
tzutil /s UTC
w32tm /resync /force | Out-Null
(Get-CimInstance Win32_OperatingSystem | ForEach-Object { "$($_.Caption) $($_.Version)" })
`, { ms: 3600000 }));
  console.log(await agent("user", "kit", `
Get-Process mock, node -ErrorAction SilentlyContinue | Stop-Process -Force
robocopy \\\\host.lan\\Data\\kit C:\\ps /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
[Environment]::SetEnvironmentVariable('PRESENCE_STUDIO_DISCORD', '\\\\.\\pipe\\ps-upgrade', 'User')
# Only for this app: the widgets of Windows use WebView2 as well and would take the port.
[Environment]::SetEnvironmentVariable('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', $null, 'User')
"files: $((Get-ChildItem C:\\ps -Recurse -File).Count)"
exit 0
`));
}

const run = async (name) => {
  console.log(`\n== ${name}`);
  console.log(await agent("user", name, helpers + phase(name)));
};
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" });

const all = {
  prepare,
  window: () => run("window"),
  background: () => run("background"),
  mute: () => run("mute"),
  /** Without the stand-in for GitHub. Only while the repository is private. */
  async private() {
    const line = (on) => agent("admin", "names", `
$hosts = "$env:SystemRoot\\System32\\drivers\\etc\\hosts"
(Get-Content $hosts) | ForEach-Object { $_ -replace '^#?(127\\.0\\.0\\.1 (github|release-assets))', '${on ? "" : "#"}$1' } | Set-Content $hosts
ipconfig /flushdns | Out-Null
`);
    await line(false);
    try {
      await run("private");
    } finally {
      await line(true);
    }
  },
  async power() {
    console.log("\n== power");
    // Like pulling the plug: the machine gets no chance to write anything down. It gives the sign
    // itself over the network, because the shared folder would show it seconds too late.
    let cut = false;
    const plug = spawn("docker", ["exec", "ps-win", "sh", "-c", "nc -l 7777; kill -9 $(pgrep -f qemu-system)"], { stdio: ["ignore", "pipe", "ignore"] });
    let files = "";
    plug.stdout.on("data", (d) => (files += d));
    plug.on("exit", () => (cut = true));
    const output = await agent("user", "power-before", helpers + phase("power-before"), { until: () => cut });
    if (output) throw new Error(output);
    console.log("power cut while the installer runs:", files);
    await sleep(3000);
    if (docker("inspect", "-f", "{{.State.Running}}", "ps-win").trim() !== "true") docker("start", "ps-win");
    else docker("restart", "-t", "1", "ps-win");
    // The start of the container wrote that file anew.
    await sleep(15000);
    forget();
    console.log(await agent("user", "power-after", helpers + phase("power-after"), { ms: 900000 }));
  },
};
const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(all).filter((n) => n !== "private")) await all[name]();
