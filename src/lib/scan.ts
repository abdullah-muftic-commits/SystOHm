import 'server-only';
import net from 'node:net';

/**
 * Malware scanning through a ClamAV daemon (clamd INSTREAM protocol) when CLAMAV_HOST is configured.
 * Without a scanner, files are marked "not_scanned" — the interface shows this honestly.
 */
export async function scanBuffer(data: Buffer): Promise<'clean' | 'infected' | 'not_scanned' | 'error'> {
  const host = process.env.CLAMAV_HOST;
  if (!host) return 'not_scanned';
  const port = Number(process.env.CLAMAV_PORT || 3310);
  return new Promise((resolveP) => {
    const sock = net.createConnection({ host, port }, () => {
      sock.write('zINSTREAM\0');
      for (let i = 0; i < data.length; i += 64 * 1024) {
        const chunk = data.subarray(i, i + 64 * 1024);
        const len = Buffer.alloc(4); len.writeUInt32BE(chunk.length);
        sock.write(len); sock.write(chunk);
      }
      sock.write(Buffer.alloc(4));
    });
    let out = '';
    sock.setTimeout(60_000, () => { sock.destroy(); resolveP('error'); });
    sock.on('data', (d) => { out += d.toString(); });
    sock.on('end', () => resolveP(/OK/.test(out) && !/FOUND/.test(out) ? 'clean' : /FOUND/.test(out) ? 'infected' : 'error'));
    sock.on('error', () => resolveP('error'));
  });
}
