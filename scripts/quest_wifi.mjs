// Windows fallback when IP Helper has a portproxy entry but no active LAN listener.
// TLS stays between the Quest and Caddy. Never read or log the HTTP payload.
import { spawn } from 'node:child_process';
import { createConnection, createServer, isIPv4 } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const port = 3443;
const profile = `
$ErrorActionPreference = 'Stop'
$owner = Get-Process -Id $env:VENOM_XR_PID
while (!$owner.HasExited) {
  try {
    $ip = Get-NetIPAddress -IPAddress $env:VENOM_XR_HOST -AddressFamily IPv4 -AddressState Preferred
    $wifi = Get-NetAdapter -InterfaceIndex $ip.InterfaceIndex
    $network = Get-NetConnectionProfile -InterfaceIndex $ip.InterfaceIndex
    if ($wifi.InterfaceType -eq 71 -and $network.NetworkCategory -eq 'Private') {
      'private-wifi'
    } else { 'blocked' }
  } catch { 'blocked' }
  Start-Sleep -Seconds 5
}
`;

export function checkAddresses(host, quest) {
  const local = /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./;
  if (!isIPv4(host) || !isIPv4(quest) || !local.test(host) || !local.test(quest) || quest === host) {
    throw new Error('Provide separate private IPv4 addresses for the Wi-Fi adapter and Quest.');
  }
}

export function relay(quest, connect = createConnection) {
  const sockets = new Set();
  let allowed = false;
  const server = createServer(client => {
    if (!allowed || client.remoteAddress !== quest) {
      client.destroy();
      return;
    }
    const upstream = connect({ host: '127.0.0.1', port });
    const close = () => {
      client.destroy();
      upstream.destroy();
      sockets.delete(client);
    };
    sockets.add(client);
    for (const socket of [client, upstream]) {
      socket.on('error', close);
      socket.on('close', close);
      socket.setTimeout(120000, close);
      socket.setNoDelay(true);
    }
    client.pipe(upstream).pipe(client);
  });
  return {
    server,
    setAllowed(value) {
      allowed = value;
      if (!allowed) {
        if (server.listening) server.close();
        for (const socket of sockets) socket.destroy();
      }
    },
  };
}

function run(host, quest) {
  checkAddresses(host, quest);
  const { server, setAllowed } = relay(quest);
  // If Windows brings the original listener back, leave it alone.
  server.on('error', error => console.error('Venom XR Wi-Fi:', error.code));
  const monitor = spawn(
    resolve(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', profile],
    {
      env: { ...process.env, VENOM_XR_HOST: host, VENOM_XR_PID: String(process.pid) },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  let expires;
  const stop = () => {
    clearTimeout(expires);
    setAllowed(false);
  };
  monitor.on('error', stop);
  monitor.on('close', () => {
    stop();
    setTimeout(() => run(host, quest), 10000);
  });
  createInterface({ input: monitor.stdout }).on('line', line => {
    clearTimeout(expires);
    expires = setTimeout(stop, 12000);
    const allowed = line.trim() === 'private-wifi';
    setAllowed(allowed);
    if (allowed && !server.listening) server.listen({ host, port, exclusive: true });
  });
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(...process.argv.slice(2));
}
