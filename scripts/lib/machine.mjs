// A stable, anonymous machine id: the OS hardware UUID, hashed with a product salt so the raw id never leaves the computer.
import {createHash} from 'node:crypto';
import {hostname} from 'node:os';
import {MAC, WIN, run} from './common.mjs';

export function machineId() {
  let raw = '';
  if (MAC) raw = (run('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']).out.match(/"IOPlatformUUID" = "([^"]+)"/) || [])[1] || '';
  else if (WIN) raw = (run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']).out.match(/MachineGuid\s+REG_SZ\s+(\S+)/) || [])[1] || '';
  else raw = run('cat', ['/etc/machine-id']).out;
  if (!raw) raw = `host:${hostname()}`;
  return createHash('sha256').update(`magik-studio:v1:${raw}`).digest('hex');
}
export const machineLabel = () => `${process.platform === 'darwin' ? 'Mac' : process.platform === 'win32' ? 'Windows PC' : 'Linux'} (${hostname()})`;
