import os from 'node:os';

/**
 * Auto-detects the host machine's local Wi-Fi IPv4 address so /tv QR codes
 * allow phones on the same home Wi-Fi to scan and connect immediately.
 * In cloud deployments, set PUBLIC_URL (e.g. https://corsairs.fly.dev).
 */
export function detectJoinUrlBase(port: number): string {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/$/, '');
  }
  if (process.env.FLY_APP_NAME) {
    return `https://${process.env.FLY_APP_NAME}.fly.dev`;
  }
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    const entries = nets[name] ?? [];
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        return `http://${net.address}:${port}`;
      }
    }
  }
  return `http://localhost:${port}`;
}

export function generateRoomCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Omit ambiguous I, O
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `P${Math.floor(100 + Math.random() * 900)}`;
}
